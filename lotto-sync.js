(() => {
  "use strict";
  const storageKey = "lotto645_sync_v1";
  const config = window.LOTTO_SUPABASE;
  const methods = {
    general: "종합 추천",
    fixed_excluded: "고정수·제외수",
    reduction: "번호 줄이기",
    manual: "GPT 직접 입력",
    legacy_unknown: "기존 추천 (방식 미확인)",
  };
  let client;
  let session;
  let running = false;
  let retryTimer;
  let retryDelay = 5000;
  let currentRound;
  const element = id => document.getElementById(id);
  const status = message => { element("lottoSyncStatus").textContent = message; };
  const read = () => JSON.parse(localStorage.getItem(storageKey) || '{"version":1,"owner":null,"records":{},"deleted":{}}');
  const write = state => localStorage.setItem(storageKey, JSON.stringify(state));
  const recent = () => Number(document.getElementById("lottoRoundFilter").value);
  const active = state => Object.values(state.records).filter(record => !state.deleted[record.id]);
  const nativeId = () => "new:" + crypto.randomUUID();
  const iso = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const draw = value => Number.isInteger(value) && value > 0 ? value : null;
  const validSet = item => Array.isArray(item.numbers) && item.numbers.length === 6
    && new Set(item.numbers).size === 6 && item.numbers.every(n => Number.isInteger(n) && n >= 1 && n <= 45);
  const stable = value => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    }
    return value;
  };

  async function legacyId(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(stable(value)));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return "legacy:" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  }

  function add(record, persist) {
    const previous = localStorage.getItem(storageKey);
    const state = read();
    state.records[record.id] = record;
    write(state);
    try {
      persist?.(record.id);
    } catch (error) {
      if (previous === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previous);
      throw error;
    }
    changed();
    return record.id;
  }

  function remove(ids) {
    const state = read();
    for (const id of ids.filter(Boolean)) state.deleted[id] ??= new Date().toISOString();
    write(state);
    changed();
  }

  function recommendation(item, snapshot, method, id = nativeId()) {
    return {
      id, method, target_draw: draw(item.targetDraw), base_draw: draw(item.baseDraw),
      saved_at: iso(item.savedAt), settings: item.settings ?? null,
      weights: snapshot?.weights ?? null, appearances: snapshot?.appearances ?? null,
      sets: (item.sets || []).map((set, index) => Array.isArray(set)
        ? { numbers: set, rarity: item.settings?.rarity?.[index] ?? null }
        : { numbers: set?.numbers, rarity: set?.rarity ?? null }).filter(validSet),
      archived_result: item.result ?? null,
    };
  }

  function methodFor(item) {
    if (item.source === "gpt") return "manual";
    if (!Array.isArray(item.settings?.fixed) || !Array.isArray(item.settings?.excluded)) return "legacy_unknown";
    return item.settings.fixed.length || item.settings.excluded.length ? "fixed_excluded" : "general";
  }

  function reduction(record, set, id = nativeId()) {
    const { ranking, sets, result, ...settings } = record;
    return {
      id, method: "reduction", target_draw: draw(record.targetDraw), base_draw: draw(record.baseDraw),
      saved_at: iso(set ? set.savedAt : record.candidateSavedAt),
      settings, weights: ranking ?? null, appearances: ranking?.map(({number, appearances}) => ({number, appearances})) ?? null,
      sets: set && validSet(set) ? [{numbers: set.numbers, savedAt: set.savedAt}] : [],
      archived_result: result ?? null,
    };
  }

  const historicalIdentity = record => ({
    method: record.method, draw: record.target_draw, savedAt: record.saved_at,
    sets: record.sets.map(set => set.numbers),
  });

  async function removeLegacy(record) {
    if (!record) return;
    try { remove([record.syncId || await legacyId(historicalIdentity(record))]); }
    catch (error) { status("삭제 기록 저장 실패 · " + error.message); }
  }

  async function archiveRecords(path) {
    const response = await fetch(path, {cache: "no-store"});
    if (!response.ok) throw Error("기존 보관본을 읽을 수 없습니다.");
    const archive = await response.json();
    if (!Array.isArray(archive.records)) throw Error("기존 보관본 형식이 잘못됐습니다.");
    return archive.records;
  }

  async function migrateLocal(owner) {
    const state = read();
    if (state.owner && state.owner !== owner) throw Error("이 기기에 이미 연결된 계정으로 로그인하세요.");
    if (state.migrated) return;
    const raw = key => JSON.parse(localStorage.getItem(key) || "null");
    const history = raw("lotto645_recommendation_history_v1") ?? [];
    const latest = raw("lotto645_saved_sets_v2");
    const deleted = new Set(raw("lotto645_recommendation_history_deleted_v1") ?? []);
    const reduced = raw("lotto645_number_reduction_history_v1")?.records ?? [];
    const migrated = new Map();
    const [archived, reductionArchive] = await Promise.all([
      archiveRecords("./lotto_analysis_history.json"),
      archiveRecords("./lotto_number_reduction_history.json"),
    ]);
    for (const item of [...archived, ...history, ...(latest ? [latest] : [])]) {
      if (item.syncId || isRecommendationDeleted(item,deleted)) continue;
      const normalized = recommendation(item, null, methodFor(item));
      delete normalized.id;
      const id = await legacyId(historicalIdentity(normalized));
      if (normalized.sets.length) {
        normalized.archived_result ??= migrated.get(id)?.archived_result ?? null;
        migrated.set(id, {...normalized, id});
      }
    }
    for (const item of reduced) {
      const keys = [];
      if (item.candidateSavedAt && !item.candidateSyncId) keys.push(null);
      keys.push(...(item.sets || []).filter(set => !set.syncId));
      for (const set of keys) {
        const normalized = reduction(item, set);
        const archive = reductionArchive.find(row => row.targetDraw === item.targetDraw);
        if (!normalized.archived_result && archive?.result) {
          const {sets: archivedSets, ...result} = archive.result;
          const compared = set && archivedSets?.find(entry => entry.savedAt === set.savedAt
            && entry.numbers?.join(",") === set.numbers.join(","));
          if (!set && archive.candidateSavedAt === item.candidateSavedAt) normalized.archived_result = result;
          if (compared) normalized.archived_result = {winning: result.winning, bonus: result.bonus, sets: [compared]};
        }
        delete normalized.id;
        const id = await legacyId(historicalIdentity(normalized));
        migrated.set(id, {...normalized, id});
      }
    }
    const current = read();
    for (const item of migrated.values()) current.records[item.id] ??= item;
    current.owner = owner;
    current.migrated = true;
    current.legacyBackup = {history, latest, deleted: [...deleted], reduced};
    write(current);
  }

  function changed() {
    render();
    window.dispatchEvent(new Event("lotto-records-updated"));
    if (session) schedule(0);
    else status("기기에 저장됨 · 로그인 후 동기화");
  }

  function schedule(delay) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(sync, delay);
  }

  async function pages(db, table, fields) {
    const rows = [];
    for (let start = 0; ; start += 200) {
      const request = await db.from(table).select(fields).order("id").range(start, start + 199);
      if (request.error) throw request.error;
      rows.push(...request.data);
      if (request.data.length < 200) return rows;
    }
  }

  async function upload(db, table, rows) {
    for (let start = 0; start < rows.length; start += 100) {
      const {error} = await db.from(table).upsert(rows.slice(start, start + 100), {
        onConflict: "user_id,id", ignoreDuplicates: true,
      });
      if (error) throw error;
    }
  }

  async function sync() {
    if (running || !session) return;
    if (!navigator.onLine) {
      status("오프라인 · 연결되면 다시 시도");
      return;
    }
    running = true;
    const account = session.user.id;
    const db = window.supabase.createClient(config.url, config.key, {
      accessToken: async () => {
        if (session?.user.id !== account) throw Error("동기화 중 계정이 변경됐습니다.");
        return session.access_token;
      },
    });
    try {
      status("동기화 중");
      await migrateLocal(account);
      const state = read();
      const [remoteRecords, remoteDeletes] = await Promise.all([
        pages(db, "lotto_records", "*"),
        pages(db, "lotto_deletions", "id,deleted_at"),
      ]);
      const remoteIds = new Set(remoteRecords.map(row => row.id));
      const deleted = new Map(remoteDeletes.map(row => [row.id, row.deleted_at]));
      await upload(db, "lotto_deletions", Object.entries(state.deleted)
        .filter(([id]) => !deleted.has(id)).map(([id, deleted_at]) => ({user_id: account, id, deleted_at})));
      await upload(db, "lotto_records", active(state)
        .filter(row => !remoteIds.has(row.id) && !deleted.has(row.id)).map(row => ({...row, user_id: account})));
      const current = read();
      if (session?.user.id !== account || current.owner !== account) return;
      for (const {user_id, received_at, ...row} of remoteRecords) current.records[row.id] = row;
      for (const [id, time] of deleted) current.deleted[id] ??= time;
      const pending = Object.keys(current.records).some(id => !state.records[id] && !remoteIds.has(id))
        || Object.keys(current.deleted).some(id => !state.deleted[id] && !deleted.has(id));
      write(current);
      render();
      window.dispatchEvent(new Event("lotto-records-updated"));
      retryDelay = 5000;
      status("동기화 완료");
      if (pending) schedule(0);
    } catch (error) {
      console.warn("LOTTO 동기화 실패", error.message);
      status("동기화 실패 · 기기 저장본 유지 · 자동 재시도");
      schedule(retryDelay);
      retryDelay = Math.min(retryDelay * 2, 60000);
    } finally {
      running = false;
    }
  }

  function render() {
    const list = element("lottoSavedMethods");
    if (!list) return;
    const requested = recent();
    const records = active(read()).filter(row => row.target_draw === requested);
    list.replaceChildren();
    for (const [method, label] of Object.entries(methods)) {
      if (["manual", "legacy_unknown"].includes(method) && !records.some(row => row.method === method)) continue;
      const rows = records.filter(row => row.method === method).sort((a, b) => (b.saved_at || "").localeCompare(a.saved_at || ""));
      const group = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = label + " · " + rows.reduce((n, row) => n + row.sets.length, 0) + "세트";
      group.append(summary);
      for (const row of rows) {
        const line = document.createElement("p");
        line.textContent = (row.saved_at ? new Date(row.saved_at).toLocaleString("ko-KR") : "저장 시각 미확인")
          + " · " + (row.sets.map(set => set.numbers.join(" ")).join(" / ") || "후보군");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "삭제";
        button.onclick = () => {
          if (confirm("이 기록을 삭제할까요?")) remove([row.id]);
        };
        line.append(" ", button);
        group.append(line);
      }
      list.append(group);
    }
  }

  function setRound(next) {
    currentRound = next;
    const field = element("lottoRoundFilter");
    if (field && !field.value && next) field.value = next;
    render();
  }

  function savedSetsForDraw(targetDraw) {
    const state = read();
    const records = active(state).filter(record => record.target_draw === targetDraw);
    if (!state.migrated) {
      const legacy = getHistory()
        .filter(item => item.targetDraw === targetDraw && !item.syncId)
        .map(item => recommendation(item, null, methodFor(item), null));
      for (const record of getReductionHistory().records) {
        if (record.targetDraw !== targetDraw) continue;
        for (const set of record.sets || []) {
          if (!set.syncId) legacy.push(reduction(record, set, null));
        }
      }
      const keys = new Set(records.map(record => JSON.stringify(historicalIdentity(record))));
      for (const record of legacy) {
        const key = JSON.stringify(historicalIdentity(record));
        if (!keys.has(key)) records.push(record);
        keys.add(key);
      }
    }
    return Object.entries(methods).map(([method, label]) => ({
      label,
      sets: records.filter(row => row.method === method)
        .sort((a, b) => (a.saved_at || "").localeCompare(b.saved_at || ""))
        .flatMap(row => row.sets.filter(validSet).map(set => set.numbers)),
    })).filter(group => group.sets.length);
  }

  function bindEmailSignIn() {
    const requestForm = element("lottoRequestCode");
    const verifyForm = element("lottoVerifyCode");
    const emailField = element("lottoEmail");
    const codeField = element("lottoEmailCode");
    const sendButton = element("lottoSendCode");
    const confirmButton = element("lottoConfirmCode");
    let busy = false;

    async function runAuth(action, pending, failure) {
      if (busy || session) return;
      if (!client) { status("온라인에서 앱을 다시 열어 로그인하세요."); return; }
      busy = true;
      sendButton.disabled = true;
      confirmButton.disabled = true;
      status(pending);
      try {
        await action();
      } catch {
        if (!session) status(failure);
      } finally {
        busy = false;
        sendButton.disabled = false;
        confirmButton.disabled = false;
      }
    }

    requestForm.onsubmit = event => {
      event.preventDefault();
      const email = emailField.value.trim();
      return runAuth(async () => {
        const {error} = await client.auth.signInWithOtp({email, options: {
          emailRedirectTo: location.origin + location.pathname,
        }});
        if (error) {
          status(error.status === 429
            ? "인증 메일 요청이 많습니다. 잠시 후 다시 시도해 주세요."
            : "인증 메일을 보내지 못했습니다. 이메일을 확인하고 다시 시도해 주세요.");
          return;
        }
        if (!session) status("메일로 받은 인증번호를 이 화면에 입력해 주세요.");
      }, "인증 메일을 보내는 중…", "인증 메일을 보내지 못했습니다. 연결을 확인해 주세요.");
    };

    verifyForm.onsubmit = event => {
      event.preventDefault();
      if (!requestForm.reportValidity()) return;
      const email = emailField.value.trim();
      const token = codeField.value.trim();
      return runAuth(async () => {
        const {error} = await client.auth.verifyOtp({email, token, type: "email"});
        if (error) {
          status(error.status === 429
            ? "인증 시도가 많습니다. 잠시 후 다시 시도해 주세요."
            : "인증번호를 확인해 주세요. 만료됐으면 새 번호를 받아 주세요.");
        }
      }, "인증번호를 확인하는 중…", "로그인할 수 없습니다. 연결을 확인하고 다시 시도해 주세요.");
    };
  }

  function exportFile() {
    const state = read();
    const legacyKeys = [
      "lotto645_recommendation_history_v1", "lotto645_saved_sets_v2",
      "lotto645_recommendation_history_deleted_v1", "lotto645_number_reduction_history_v1",
      "lotto645_recovery_1243_v1",
    ];
    state.originalLocalStorage = Object.fromEntries(legacyKeys.map(key => [key, localStorage.getItem(key)]));
    const blob = new Blob([JSON.stringify(state, null, 2)], {type: "application/json"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lotto645-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function validId(id) {
    return /^(new|legacy):[a-f0-9-]{32,64}$/.test(id);
  }

  async function importLegacyCopy(text) {
    const format = [
      ["GITHUB_ARCHIVE_JSON", false],
      ["NUMBER_REDUCTION_HISTORY_JSON", true],
    ].find(([label]) => text.includes("[" + label + "]") && text.includes("[/" + label + "]"));
    if (!format) throw Error("기존 앱에서 복사한 분석자료를 붙여넣으세요.");
    const [label, reduced] = format;
    const opening = "[" + label + "]";
    const closing = "[/" + label + "]";
    const start = text.indexOf(opening) + opening.length;
    const archive = JSON.parse(text.slice(start, text.indexOf(closing, start)));
    if (archive.schemaVersion !== 1 || !Array.isArray(archive.records)) throw Error("기존 분석자료 형식을 확인하세요.");
    const normalized = [];
    for (const record of archive.records) {
      if (!draw(record.targetDraw) || !Array.isArray(record.sets)) throw Error("회차 또는 추천 세트 형식이 잘못됐습니다.");
      if (reduced) {
        if (record.candidateSavedAt) normalized.push(reduction(record, null));
        for (const set of record.sets) {
          if (!validSet(set)) throw Error("번호 줄이기 조합 형식이 잘못됐습니다.");
          const item = reduction(record, set);
          if (record.result) {
            const {sets: results, ...result} = record.result;
            const matching = results?.find(row => row.savedAt === set.savedAt
              && row.numbers?.join(",") === set.numbers.join(","));
            item.archived_result = {...result, sets: matching ? [matching] : []};
          }
          normalized.push(item);
        }
      } else {
        const item = recommendation(record, null, methodFor(record));
        if (!item.sets.length || item.sets.length !== record.sets.length) throw Error("추천 조합 형식이 잘못됐습니다.");
        normalized.push(item);
      }
    }
    const entries = await Promise.all(normalized.map(async item => {
      const identity = historicalIdentity(item);
      return {...item, id: await legacyId(identity)};
    }));
    const state = read();
    const existing = new Set(Object.values(state.records).map(item => JSON.stringify(stable(historicalIdentity(item)))));
    let imported = 0;
    for (const item of entries) {
      const fingerprint = JSON.stringify(stable(historicalIdentity(item)));
      if (state.deleted[item.id] || existing.has(fingerprint)) continue;
      state.records[item.id] = item;
      existing.add(fingerprint);
      imported++;
    }
    write(state);
    changed();
    return imported;
  }

  async function restore(file) {
    const backup = JSON.parse(await file.text());
    const state = read();
    if (backup.version !== 1 || !backup.records || !backup.deleted) throw Error("LOTTO 6/45 백업 형식이 아닙니다.");
    if (backup.owner && state.owner !== backup.owner) throw Error("백업을 만든 계정으로 로그인하세요.");
    for (const [id, when] of Object.entries(backup.deleted)) {
      if (!validId(id) || !iso(when)) throw Error("삭제 이력이 잘못됐습니다.");
      state.deleted[id] ??= when;
    }
    for (const [id, record] of Object.entries(backup.records)) {
      if (!validId(id) || id !== record.id || !Object.hasOwn(methods, record.method) || !Array.isArray(record.sets)
        || record.sets.length > 1000 || !record.sets.every(validSet)) throw Error("추천 기록이 잘못됐습니다.");
      if (!state.deleted[id] && !state.records[id]) {
        const {method, target_draw, base_draw, saved_at, settings, weights, appearances, sets, archived_result} = record;
        state.records[id] = {id, method, target_draw: draw(target_draw), base_draw: draw(base_draw),
          saved_at: iso(saved_at), settings, weights, appearances, sets, archived_result};
      }
    }
    write(state);
    changed();
  }

  window.lottoData = {
    saveRecommendation: (item, snapshot, persist) => add(recommendation(item, snapshot, methodFor(item)), persist),
    saveReduction: (record, set, persist) => add(reduction(record, set), persist),
    remove, setRound, savedSetsForDraw,
    removeRecommendation: item => item?.syncId
      ? remove([item.syncId])
      : removeLegacy(item && recommendation(item, null, methodFor(item))),
    removeReduction: (record, set) => set?.syncId
      ? remove([set.syncId])
      : removeLegacy(set && reduction(record, set)),
  };

  document.addEventListener("DOMContentLoaded", () => {
    if (!element("lottoSyncStatus")) return;
    navigator.serviceWorker?.register("./lotto-sw.js").catch(error => console.warn("오프라인 캐시 등록 실패", error.message));
    element("lottoRoundFilter").oninput = render;
    element("lottoBackup").onclick = exportFile;
    element("lottoImportLegacy").onsubmit = async event => {
      event.preventDefault();
      const input = element("lottoLegacyInput");
      const button = element("lottoLegacySubmit");
      button.disabled = true;
      try {
        const count = await importLegacyCopy(input.value);
        input.value = "";
        element("lottoLegacyResult").textContent = count + "건 가져옴 · 중복과 삭제 표시가 있는 기록 제외";
      } catch (error) {
        element("lottoLegacyResult").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    element("lottoRestore").onchange = async event => {
      const file = event.target.files[0];
      if (!file) return;
      try { await restore(file); }
      catch (error) { status(error.message); }
      finally { event.target.value = ""; }
    };
    const copyRound = async targetDraw => {
      try {
        const records = active(read()).filter(row => row.target_draw === targetDraw);
        const resultOf = async () => {
          const response = await fetch("./lotto_data.json");
          if (!response.ok) return null;
          return (await response.json()).find(row => row.draw === targetDraw) ?? null;
        };
        const winning = await resultOf().catch(() => null);
        await navigator.clipboard.writeText(JSON.stringify({targetDraw, winning, records}, null, 2));
        status(targetDraw + "회 분석자료 복사 완료");
      } catch { status("복사 실패 · JSON 백업을 사용하세요."); }
    };
    element("lottoCopyRound").onclick = () => copyRound(recent());
    element("lottoCopyCurrent").onclick = () => copyRound(currentRound);
    bindEmailSignIn();
    element("lottoSignOut").onclick = async () => {
      if (client) await client.auth.signOut({scope: "local"});
    };
    element("lottoRetry").onclick = () => schedule(0);
    addEventListener("online", () => schedule(0));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") schedule(0);
    });
    render();
    if (!window.supabase || !config) return;
    const callback = new URLSearchParams(location.search);
    const fragment = new URLSearchParams(location.hash.slice(1));
    const signingIn = callback.has("code") || fragment.has("access_token");
    const callbackError = callback.get("error_code") || fragment.get("error_code");
    client = window.supabase.createClient(config.url, config.key, {
      auth: {flowType: "pkce", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true},
    });
    client.auth.onAuthStateChange((_event, next) => {
      session = next;
      element("lottoSignIn").hidden = !!next;
      element("lottoSignOut").hidden = !next;
      if (next) element("lottoEmailCode").value = "";
      if (next && read().owner && read().owner !== next.user.id) {
        status("이 기기에 이미 연결된 계정으로 로그인하세요.");
        return;
      }
      if (next) schedule(0);
      else if (callbackError === "otp_expired") status("로그인 링크가 만료되었거나 이미 사용됐습니다. 새 인증번호를 받아 주세요.");
      else if (callbackError || signingIn) status("링크 인증을 완료하지 못했습니다. 이메일 인증번호로 로그인해 주세요.");
      else status("로그인 후 Supabase 동기화");
    });
  });
})();
