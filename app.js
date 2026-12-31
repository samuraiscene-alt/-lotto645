let rows = [];
let sourceRows = [];
let current = [];
let generated = [];
let generatedDataSnapshot = null;
let latestDrawData = null;
let loadingDraws = false;
let lastDrawCheck = 0;
let recommendationStrategy = "balanced";
let rareMode = false;
let rarityNumbers = [];

const $ = id => document.getElementById(id);

let saveSuccessTimer = null;
function showSaveSuccess(){
  const overlay=$("saveSuccessOverlay");
  if(!overlay)return;
  clearTimeout(saveSuccessTimer);
  overlay.classList.remove("show");
  overlay.setAttribute("aria-hidden","false");
  void overlay.offsetWidth;
  overlay.classList.add("show");
  saveSuccessTimer=setTimeout(()=>{
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden","true");
  },950);
}
const STORAGE_KEY = "lotto645_saved_sets_v2";
const HISTORY_KEY = "lotto645_recommendation_history_v1";
const HISTORY_DELETED_KEY = "lotto645_recommendation_history_deleted_v1";
const PERFORMANCE_MIN_DRAWS = 3;
const PERFORMANCE_MAX_ADJUST = 0.08;
const RECOVERY_1243_KEY = "lotto645_recovery_1243_v1";
const RECOVERY_1243 = {
  savedAt:"2026-09-26T14:38:00+09:00",
  baseDraw:1242,
  targetDraw:1243,
  sets:[
    [10,11,31,36,38,42],
    [10,12,22,37,42,43],
    [1,7,20,29,34,42],
    [19,22,29,31,39,42],
    [2,7,15,19,33,44],
    [16,19,20,31,40,43],
    [2,7,10,19,29,31],
    [19,20,24,30,39,43],
    [13,20,23,32,37,43],
    [2,12,15,19,28,32]
  ],
  settings:{strategy:"balanced",rareMode:true,period:"52",fixed:[],excluded:[5,6,8,9,14,17,21,26,35,45],setCount:10,rarity:[92,76,5,89,4,89,26,92,21,7]}
};

function formatInputRow(r){
  return `${r.draw} - ${r.nums.join(" ")} - ${r.bonus}`;
}

function parseManualLine(line){
  const parts = line.trim().split(/\s*-\s*/);
  if(parts.length !== 3) return null;
  const draw = Number(parts[0].replace(/[^\d]/g,""));
  const nums = parts[1].trim().split(/[,\s]+/).map(Number).filter(Boolean);
  const bonus = Number(parts[2].replace(/[^\d]/g,""));
  if(!draw || nums.length !== 6 || nums.some(n=>n<1||n>45) || bonus<1 || bonus>45) return null;
  const matched = sourceRows.find(r => r.draw === draw);
  return {draw, nums, bonus, date: matched?.date || null};
}

function parse(){
  rows = $("data").value.trim().split(/\n+/).map(parseManualLine).filter(Boolean).sort((a,b)=>b.draw-a.draw);
}

function periodCount(){
  const v = $("period").value;
  return v === "all" ? Infinity : Number(v);
}

function filtered(){
  const n = periodCount();
  return Number.isFinite(n) ? rows.slice(0,n) : rows;
}

function periodLabel(){
  const map = {
    "52":"최근 1년",
    "26":"최근 6개월",
    "13":"최근 3개월",
    "10":"최근 10회",
    "20":"최근 20회",
    "30":"최근 30회",
    "all":"전체"
  };
  return map[$("period").value] || "선택 기간";
}

function lottoColorClass(n){
  if(n >= 1 && n <= 10) return "ball-yellow";
  if(n <= 20) return "ball-blue";
  if(n <= 30) return "ball-red";
  if(n <= 40) return "ball-gray";
  return "ball-green";
}

function syncRankPeriodTabs(){
  const rankBtn=$("rankWheelBtn");
  if(rankBtn){
    const labels={"52":"1년","26":"6개월","13":"3개월","10":"최근 10회","20":"최근 20회","30":"최근 30회","all":"전체"};
    rankBtn.querySelector("span").textContent=labels[$("period").value]||periodLabel();
  }
  const periodBtn=$("periodWheelBtn");
  if(periodBtn) periodBtn.querySelector("span").textContent=periodLabel();
}

function analyze(){
  parse();
  current = filtered();
  $("grades").classList.toggle("empty",!current.length);
  $("frequencyRank").classList.toggle("empty",!current.length);

  const count = Array(46).fill(0);
  current.forEach(r => r.nums.forEach(n => count[n]++));

  const ranked = Array.from({length:45},(_,i)=>i+1)
    .sort((a,b)=>count[b]-count[a] || a-b);

  const grades = Array.from({length:10},()=>[]);

  ranked.forEach((n,i)=>{
    grades[Math.min(9,Math.floor(i*10/45))].push(n);
  });

  $("grades").innerHTML = grades.map((g,i)=>`
    <div class="grade">
      <div class="gradeTitle">${i+1}등급</div>
      <div class="gradeNums">
        ${g.map(n=>`<span class="gradeNum">${n}<small class="gradeCount">(${count[n]})</small></span>`).join(" · ")}
      </div>
    </div>
  `).join("");

  const groupedRanks = [];

  for(const n of ranked){
    const hits = count[n];
    let group = groupedRanks[groupedRanks.length - 1];

    if(!group || group.hits !== hits){
      group = {
        hits,
        nums:[]
      };
      groupedRanks.push(group);
    }

    group.nums.push(n);
  }

  $("frequencyRank").innerHTML = groupedRanks.map((group,i)=>`
    <div class="rankItem">
      <span class="rankNo">${i+1}위</span>
      <span class="rankValue">${group.nums.join(", ")}</span>
      <span class="rankCount">${group.hits}회</span>
    </div>
  `).join("");

  const zeroes = ranked.filter(n=>count[n]===0);

  $("zeroBox").innerHTML = zeroes.length
    ? `<b>0회 출현</b> · ${zeroes.join(" · ")}`
    : `<b>0회 출현 번호 없음</b>`;


  $("totalHits").textContent =
    `${current.length}회 / ${current.length*6}개 번호`;

  window.stats = {
    count,
    ranked,
    grades
  };
  syncRankPeriodTabs();
}

function setLatestUI(){
  if(!latestDrawData) return;

  $("latestDraw").textContent =
    `${latestDrawData.draw}회`;

  $("latestNumbers").innerHTML =
    latestDrawData.nums
      .map(n=>`
        <span class="lottoBall ${lottoColorClass(n)}">${n}</span>
      `)
      .join("")
    +
    `<span class="plus">+</span>`
    +
    `<span class="lottoBall bonusBall ${lottoColorClass(latestDrawData.bonus)}">
      ${latestDrawData.bonus}
    </span>`;
}

function setStatus(kind,text){
  const el = $("updateStatus");
  el.className = `status ${kind}`;
  el.textContent = text;
}

const LIVE_DRAW_FILE = "https://raw.githubusercontent.com/samuraiscene-alt/-lotto645/main/lotto_data.json";
const DRAW_CACHE_KEY = "lotto645_published_draws_v1";
const DRAW_POPUP_KEY = "lotto645_weekly_popup_seen_v1";
const HOUR_MS = 60*60*1000;

async function fetchPublishedDraws(url){
  const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw new Error("당첨번호 파일을 읽을 수 없습니다.");
  const data=await response.json();
  if(!Array.isArray(data)) throw new Error("당첨번호 자료 형식이 잘못됐습니다.");
  return data.map(row=>({
    draw:Number(row.draw),date:row.date||null,
    nums:Array.isArray(row.nums)?row.nums.map(Number):[],bonus:Number(row.bonus)
  })).filter(row=>Number.isInteger(row.draw)&&row.draw>0&&
    row.nums.length===6&&new Set([...row.nums,row.bonus]).size===7&&
    [...row.nums,row.bonus].every(n=>Number.isInteger(n)&&n>=1&&n<=45))
    .sort((a,b)=>b.draw-a.draw);
}

async function loadAutoData(){
  if(loadingDraws) return;
  loadingDraws=true;
  lastDrawCheck=Date.now();
  setStatus("checking","업데이트 확인 중");

  try{
    const [live,bundled]=await Promise.allSettled([
      fetchPublishedDraws(LIVE_DRAW_FILE+"?t="+lastDrawCheck),
      fetchPublishedDraws("./lotto_data.json?t="+lastDrawCheck)
    ]);
    let cached=[];
    try{cached=JSON.parse(localStorage.getItem(DRAW_CACHE_KEY)||"[]");}catch{}
    sourceRows=[live.value,bundled.value,sourceRows,cached]
      .filter(rows=>Array.isArray(rows)&&rows.length)
      .sort((a,b)=>b[0].draw-a[0].draw)[0]||[];
    if(!sourceRows.length) throw new Error("당첨 데이터가 없습니다.");
    try{localStorage.setItem(DRAW_CACHE_KEY,JSON.stringify(sourceRows));}catch{}

    latestDrawData = sourceRows[0];
    window.lottoData?.setRound(latestDrawData.draw + 1);

    $("data").value =
      sourceRows.map(formatInputRow).join("\n");

    setLatestUI();
    analyze();
    renderReduction();
    await hydrateRecommendationHistoryArchive();

    if(live.value?.length||bundled.value?.length) setStatus("ok","최신 데이터 확인 완료");
    else setStatus("warn","기기 저장 당첨번호 표시 중");

    autoCheckSaved();
    updateDrawComparison();

  }catch(err){

    console.error(err);

    setStatus("warn","업데이트 확인 실패");
  }finally{
    loadingDraws=false;
  }
}

function drawComparisonWeek(now){
  const latest=latestDrawData;
  const recentTime=Date.parse(latest.date+"T21:00:00+09:00");
  // Monday at 00:00 in Korea starts the next draw's week.
  if(now<recentTime+27*HOUR_MS){
    return {draw:latest.draw,scheduledAt:recentTime,result:now>=recentTime?latest:null};
  }
  return {draw:latest.draw+1,scheduledAt:recentTime+168*HOUR_MS,result:null};
}

let displayedComparison="";

function updateDrawComparison(manual=false){
  if(!latestDrawData) return;
  $("openDrawComparison").hidden=false;
  const now=Date.now();
  const {draw,scheduledAt,result}=drawComparisonWeek(now);
  const dialog=$("drawComparison");
  const groups=window.lottoData?.savedSetsForDraw(draw)||[];
  const announcement=`${draw}:${result?"published":"waiting"}`;
  let seen;
  try{seen=localStorage.getItem(DRAW_POPUP_KEY);}catch{}
  const scheduled=groups.length>0&&now>=scheduledAt;
  const shouldOpen=manual||(!document.hidden&&scheduled&&seen!==announcement);
  if(!dialog.open&&!shouldOpen) return;

  const signature=JSON.stringify([draw,result,groups]);
  if(displayedComparison!==signature){
    displayedComparison=signature;
    $("drawComparisonTitle").textContent=`${draw}회 저장 번호`;
    $("drawComparisonWinning").innerHTML=result?
      `<p>당첨번호</p><div class="drawNumberLine">${result.nums.map(n=>`<span class="drawNumber">${n}</span>`).join("")}<span aria-hidden="true">+</span><span class="drawNumber drawBonus" aria-label="보너스 ${result.bonus}">${result.bonus}</span></div>`:
      "<p>당첨번호 발표 대기 중</p>";
    $("drawComparisonLegend").hidden=!result;
    const winning=new Set(result?.nums||[]);
    $("drawComparisonGroups").innerHTML=groups.map(({label,sets})=>`
      <section class="drawComparisonGroup">
        <h3>${label} <small>${sets.length}세트</small></h3>
        <ol>${sets.map(set=>{
          const hits=set.filter(n=>winning.has(n)).length;
          const bonus=set.includes(result?.bonus);
          const prize=result?prizeFor(set,result):0;
          return `<li><div class="drawNumberLine">${set.map(n=>{
            const match=winning.has(n);
            const isBonus=n===result?.bonus;
            return `<span class="drawNumber${match?" drawMatch":isBonus?" drawBonus":""}" aria-label="${n}번${match?" 일치":isBonus?" 보너스":""}">${n}</span>`;
          }).join("")}</div>${result?`<strong>${hits}개 일치${bonus?" + 보너스":""}${prize?` · ${prize}등`:""}</strong>`:""}</li>`;
        }).join("")}</ol>
      </section>`).join("")||"<p>이 회차에 저장한 조합이 없습니다.</p>";
  }
  if(!dialog.open) dialog.showModal();
  if(scheduled){
    try{localStorage.setItem(DRAW_POPUP_KEY,announcement);}catch{}
  }
}

function getIncludeNumbers(){
  return [...new Set($("include").value.split(/[,\s]+/).map(Number).filter(n=>n>=1&&n<=45))].sort((a,b)=>a-b);
}
function setIncludeNumbers(nums){
  const unique=[...new Set(nums)].filter(n=>n>=1&&n<=45&&!getExcludeNumbers().includes(n)).sort((a,b)=>a-b);
  $("include").value=unique.join(",");
  updateIncludeCount();renderIncludePicker();renderExcludePicker();
}
function updateIncludeCount(){
  const nums=getIncludeNumbers();
  $("includeCount").textContent=`고정수 ${nums.length}개`;
  $("includeSelected").textContent=nums.length?`고정수: ${nums.join(", ")} · 총 ${nums.length}개`:"선택된 고정수 없음";
}
function toggleIncludeNumber(n){
  const nums=getIncludeNumbers();
  if(nums.includes(n)){setIncludeNumbers(nums.filter(x=>x!==n));return;}
  if(getExcludeNumbers().includes(n)){alert("제외수로 선택된 번호입니다.");return;}
  
  setIncludeNumbers([...nums,n]);
}
function renderIncludePicker(){
  renderNumberPicker("includeGrid","includeNum",new Set(getIncludeNumbers()),toggleIncludeNumber,{
    numbers:new Set(getExcludeNumbers()),label:"제외수로 선택됨"
  });
}

function renderNumberPicker(id,buttonClass,selected,toggle,unavailable){
  const grid=$(id);
  if(!grid.childElementCount){
    grid.innerHTML=Array.from({length:45},(_,i)=>{
      const n=i+1;
      return `<button type="button" class="${buttonClass}" data-number="${n}">${n}</button>`;
    }).join("");
    for(const button of grid.children) button.onclick=()=>toggle(Number(button.dataset.number));
  }
  for(const button of grid.children){
    const n=Number(button.dataset.number);
    const pressed=selected.has(n);
    button.classList.toggle("selected",pressed);
    button.disabled=Boolean(unavailable?.numbers.has(n));
    if(button.disabled){
      button.removeAttribute("aria-pressed");
      button.setAttribute("aria-label",`${n}번, ${unavailable.label}`);
    }else{
      button.setAttribute("aria-pressed",String(pressed));
      button.removeAttribute("aria-label");
    }
  }
}
function getExcludeNumbers(){
  return [...new Set(
    $("exclude")
      .value
      .split(/[,\s]+/)
      .map(Number)
      .filter(n => n >= 1 && n <= 45)
  )].sort((a,b) => a-b);
}

function setExcludeNumbers(nums){
  const unique = [...new Set(nums)]
    .filter(n => n >= 1 && n <= 45)
    .sort((a,b) => a-b)
    .slice(0,39);

  $("exclude").value = unique.join(",");

  updateExcludeCount();
  renderExcludePicker();
  renderIncludePicker();
}

function updateExcludeCount(){
  const nums = getExcludeNumbers();

  $("excludeCount").textContent =
    `제외수 ${nums.length}개`;

  $("excludeSelected").textContent =
    nums.length
      ? `선택된 번호: ${nums.join(", ")} · 총 ${nums.length}개 (최대 39개)`
      : "선택된 번호 없음 · 최대 39개";
}

function toggleExcludeNumber(n){
  const nums = getExcludeNumbers();

  if(nums.includes(n)){
    setExcludeNumbers(
      nums.filter(x => x !== n)
    );
    return;
  }

  if(getIncludeNumbers().includes(n)) return;

  if(nums.length >= 39){
    alert("제외수는 최대 39개까지 선택할 수 있습니다.");
    return;
  }

  setExcludeNumbers([...nums, n]);
}

function renderExcludePicker(){
  renderNumberPicker("excludeGrid","excludeNum",new Set(getExcludeNumbers()),toggleExcludeNumber,{
    numbers:new Set(getIncludeNumbers()),label:"고정수로 선택됨"
  });
}

function excludes(){
  return new Set(getExcludeNumbers());
}
function weightedPick(pool,weights,k){
  let p=[...pool];
  let out=[];

  while(out.length<k && p.length){

    const total =
      p.reduce((s,n)=>s+weights[n],0);

    let r =
      Math.random()*total;

    let chosen =
      p[0];

    for(const n of p){

      r -= weights[n];

      if(r<=0){
        chosen=n;
        break;
      }
    }

    out.push(chosen);

    p =
      p.filter(n=>n!==chosen);
  }

  return out.sort((a,b)=>a-b);
}


const REDUCTION_TOP_SHARE = 0.099;
const REDUCTION_HISTORY_KEY = "lotto645_number_reduction_history_v1";
const REDUCTION_BOTTOM_SHARE = 0.218;
let reductionState = null;
let reductionSelected = [];

function buildReductionState(){
  if(!sourceRows.length) return null;
  const windows = [
    {key:"year",label:"1년",size:52},
    {key:"half",label:"6개월",size:26},
    {key:"quarter",label:"3개월",size:13}
  ];
  const counts = Object.fromEntries(windows.map(w=>{
    const tally=Array(46).fill(0);
    sourceRows.slice(0,w.size).forEach(row=>row.nums.forEach(n=>tally[n]++));
    return [w.key,tally];
  }));
  const ranked=Array.from({length:45},(_,i)=>i+1).sort((a,b)=>
    counts.year[b]-counts.year[a] ||
    counts.half[b]-counts.half[a] ||
    counts.quarter[b]-counts.quarter[a] ||
    a-b
  );
  const groups=[];
  for(const n of ranked){
    const key=[counts.year[n],counts.half[n],counts.quarter[n]].join("|");
    let group=groups[groups.length-1];
    if(!group||group.key!==key){
      group={key,nums:[],start:ranked.indexOf(n),end:0};
      groups.push(group);
    }
    group.nums.push(n);
    group.end=group.start+group.nums.length;
  }
  const topTarget=Math.round(45*REDUCTION_TOP_SHARE);
  const bottomTarget=Math.round(45*REDUCTION_BOTTOM_SHARE);
  const topBoundary=topTarget;
  const bottomBoundary=45-bottomTarget;
  const topExcluded=[],bottomExcluded=[],protectedTies=[];
  groups.forEach(group=>{
    const touchesTop=group.start<topBoundary;
    const touchesBottom=group.end>bottomBoundary;
    if(touchesTop&&touchesBottom){
      protectedTies.push(...group.nums);
      return;
    }
    if(touchesTop) topExcluded.push(...group.nums);
    if(touchesBottom) bottomExcluded.push(...group.nums);
  });
  const excluded=new Set([...topExcluded,...bottomExcluded]);
  const candidates=ranked.filter(n=>!excluded.has(n));
  const rankByNumber={},gradeByNumber={};
  let rank=1;
  groups.forEach((group,groupIndex)=>{
    group.nums.forEach(n=>{
      rankByNumber[n]=rank;
      gradeByNumber[n]=groupIndex+1;
    });
    rank+=group.nums.length;
  });
  return {
    baseDraw:sourceRows[0]?.draw||null,
    windows:Object.fromEntries(windows.map(w=>[w.key,Math.min(w.size,sourceRows.length)])),
    counts,ranked,groups,rankByNumber,gradeByNumber,candidates,topExcluded,bottomExcluded,
    protectedTies,topTarget,bottomTarget,topShare:REDUCTION_TOP_SHARE,bottomShare:REDUCTION_BOTTOM_SHARE
  };
}
function getReductionHistory(){
  try{
    const value=JSON.parse(localStorage.getItem(REDUCTION_HISTORY_KEY)||'{"schemaVersion":1,"records":[]}');
    return {schemaVersion:1,records:Array.isArray(value.records)?value.records:[]};
  }catch{return {schemaVersion:1,records:[]};}
}
function saveReductionHistory(history){localStorage.setItem(REDUCTION_HISTORY_KEY,JSON.stringify(history));}
function reductionRecordTemplate(state){
  const ranking=state.ranked.map(n=>({number:n,grade:state.gradeByNumber[n],rank:state.rankByNumber[n],appearances:{year:state.counts.year[n],halfYear:state.counts.half[n],threeMonths:state.counts.quarter[n]},status:state.candidates.includes(n)?"candidate":state.topExcluded.includes(n)?"excluded_top":state.bottomExcluded.includes(n)?"excluded_bottom":"tie_boundary_retained"}));
  return {schemaVersion:1,targetDraw:state.baseDraw?state.baseDraw+1:null,baseDraw:state.baseDraw,targetDate:reductionNextTargetDate(state.baseDraw),savedAt:new Date().toISOString(),candidateSavedAt:null,windows:{year:state.windows.year,halfYear:state.windows.half,threeMonths:state.windows.quarter},cutoff:{topShare:state.topShare,bottomShare:state.bottomShare,topTarget:state.topTarget,bottomTarget:state.bottomTarget},candidateNumbers:[...state.candidates],excluded:{top:[...state.topExcluded],bottom:[...state.bottomExcluded],tieBoundaryRetained:[...state.protectedTies]},ranking,sets:[]};
}
function reductionSavedDate(value){
  if(!value)return "";
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"":date.toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
}
function reductionNextTargetDate(baseDraw){
  const base=sourceRows.find(row=>row.draw===Number(baseDraw));
  if(!base?.date)return null;
  const date=new Date(base.date+"T12:00:00");
  date.setDate(date.getDate()+7);
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
function reductionRecordDate(record){
  const actual=sourceRows.find(row=>row.draw===Number(record.targetDraw));
  if(actual?.date)return actual.date;
  if(/^\d{4}-\d{2}-\d{2}$/.test(record.targetDate||""))return record.targetDate;
  return reductionNextTargetDate(record.baseDraw)||record.savedAt||"";
}
function renderReductionSaved(revealRecord){
  const allButton=$("reductionSaveAllBtn"),box=$("reductionSaved"),title=$("reductionSavedTitle"),list=$("reductionSavedList"),countLabel=$("reductionSavedCount");
  if(!allButton||!box||!title||!list)return;
  const history=getReductionHistory(),targetDraw=reductionState?.baseDraw?reductionState.baseDraw+1:null;
  const currentRecord=history.records.find(item=>item.targetDraw===targetDraw);
  const records=history.records.filter(item=>item.candidateSavedAt||(item.sets||[]).length).sort((a,b)=>reductionRecordDate(b).localeCompare(reductionRecordDate(a)));
  const totalSets=records.reduce((sum,item)=>sum+(item.sets||[]).length,0);
  allButton.disabled=!reductionState||!!currentRecord?.candidateSavedAt;
  allButton.textContent=currentRecord?.candidateSavedAt?"후보군 분석자료 저장 완료":"후보군 분석자료 저장";
  updateReductionSaveButton(currentRecord);
  box.hidden=!records.length;
  if(countLabel)countLabel.textContent=totalSets+"세트";
  title.textContent="연도별 저장 기록 · 누적 "+totalSets+"세트 / "+records.length+"주";
  const years=new Map();
  records.forEach(record=>{
    const dateText=reductionRecordDate(record),date=new Date(dateText+"T12:00:00");
    const year=Number.isNaN(date.getTime())?new Date(record.savedAt||Date.now()).getFullYear():date.getFullYear();
    const month=Number.isNaN(date.getTime())?0:date.getMonth()+1;
    if(!years.has(year))years.set(year,new Map());
    const months=years.get(year);
    if(!months.has(month))months.set(month,[]);
    months.get(month).push(record);
  });
  list.innerHTML=[...years.entries()].sort((a,b)=>b[0]-a[0]).map(([year,months])=>{
    const yearRecords=[...months.values()].flat(),yearSets=yearRecords.reduce((sum,r)=>sum+(r.sets||[]).length,0);
    const monthHtml=[...months.entries()].sort((a,b)=>b[0]-a[0]).map(([month,monthRecords])=>{
      const monthSets=monthRecords.reduce((sum,r)=>sum+(r.sets||[]).length,0);
      const weekHtml=monthRecords.map(record=>{
        const sets=record.sets||[],draw=record.targetDraw||"다음",dateText=reductionRecordDate(record),savedDate=reductionSavedDate(record.candidateSavedAt||record.savedAt),pool=(record.candidateNumbers||[]).join(" · ");
        return `<details class="reductionSavedDraw" data-draw="${Number(record.targetDraw)||""}">
          <summary><span><b>${draw}회</b><small>${sets.length}개 조합${record.candidateSavedAt?" · 후보군 저장":""}</small></span><em>${dateText}</em></summary>
          <div class="reductionSavedDrawBody">
            ${record.candidateSavedAt?`<div class="reductionCandidateArchive"><b>저장 후보군</b> ${pool||"자료 없음"}<small>저장 ${reductionSavedDate(record.candidateSavedAt)}</small></div>`:""}
            <div class="reductionSavedSets">${sets.map((item,index)=>`<div class="reductionSavedRow"><b>${index+1}.</b><span>${(item.numbers||[]).join(" · ")}<small>저장 ${reductionSavedDate(item.savedAt)}</small></span><button type="button" class="reductionDeleteBtn" data-draw="${draw}" data-index="${index}" aria-label="${draw}회 저장 번호 ${index+1} 삭제">삭제</button></div>`).join("")}</div>
          </div>
        </details>`;
      }).join("");
      return `<details class="reductionMonthGroup"><summary><span>${month}월</span><b>${monthRecords.length}주 · ${monthSets}세트</b><i aria-hidden="true">⌄</i></summary><div class="reductionMonthBody">${weekHtml}</div></details>`;
    }).join("");
    return `<details class="reductionYearGroup"><summary><span>${year}년</span><b>${months.size}개월 기록 · ${yearSets}세트</b><i aria-hidden="true">⌄</i></summary><div class="reductionYearBody">${monthHtml}</div></details>`;
  }).join("");
  if(revealRecord){
    const draw=String(Number(revealRecord.targetDraw)||"");
    const card=[...list.querySelectorAll(".reductionSavedDraw")].find(item=>item.dataset.draw===draw);
    openHistoryPath(card,list);
    box.open=true;
  }
  list.querySelectorAll(".reductionDeleteBtn").forEach(del=>del.onclick=()=>{
    const draw=Number(del.dataset.draw),index=Number(del.dataset.index),latest=getReductionHistory(),active=latest.records.find(item=>item.targetDraw===draw);
    if(!active)return;
    window.lottoData?.removeReduction(active,active.sets[index]);
    active.sets.splice(index,1);
    if(!active.sets.length&&!active.candidateSavedAt)latest.records=latest.records.filter(item=>item!==active);
    saveReductionHistory(latest);
    $("reductionSaveInfo").textContent=draw+"회 저장 조합을 삭제했어.";
    renderReductionSaved(active.sets.length||active.candidateSavedAt?active:null);
  });
}

function updateReductionSaveButton(record){
  const selected=reductionSelected.join(",");
  const alreadySaved=record?.sets?.some(item=>item.numbers.join(",")===selected);
  $("reductionPickSaveBtn").disabled=reductionSelected.length!==6||Boolean(alreadySaved);
}
function saveReductionCandidateData(){
  if(!reductionState)return;
  const history=getReductionHistory(),targetDraw=reductionState.baseDraw?reductionState.baseDraw+1:null;
  let record=history.records.find(item=>item.targetDraw===targetDraw);
  if(!record){record=reductionRecordTemplate(reductionState);history.records.push(record);}
  if(record.candidateSavedAt){$("reductionSaveInfo").textContent=`${targetDraw}회 후보군 자료는 이미 저장되어 있어.`;return;}
  record.candidateSavedAt=new Date().toISOString();
  record.candidateSyncId=window.lottoData?.saveReduction(record,null);
  history.records.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
  saveReductionHistory(history);
  $("reductionSaveInfo").textContent=`✓ ${targetDraw||"다음"}회 후보군 전체 자료 저장 완료`;
  renderReductionSaved(record);
}
function saveReductionPick(){
  if(!reductionState||reductionSelected.length!==6)return;
  const numbers=[...reductionSelected].sort((a,b)=>a-b),targetDraw=reductionState.baseDraw?reductionState.baseDraw+1:null;
  const history=getReductionHistory();
  let record=history.records.find(item=>item.targetDraw===targetDraw);
  if(!record){record=reductionRecordTemplate(reductionState);history.records.push(record);}
  if(record.sets.some(item=>item.numbers.join(",")===numbers.join(","))){$("reductionSaveInfo").textContent="이미 저장된 조합이야.";return;}
  const savedSet={numbers,savedAt:new Date().toISOString()};
  record.sets.push(savedSet);
  history.records.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
  const persist=syncId=>{
    savedSet.syncId=syncId;
    saveReductionHistory(history);
  };
  try{
    if(window.lottoData) window.lottoData.saveReduction(reductionRecordTemplate(reductionState),savedSet,persist);
    else persist();
  }catch{
    $("reductionSaveInfo").textContent="번호 저장에 실패했습니다. 기기 저장 공간을 확인해 주세요.";
    return;
  }
  $("reductionSaveInfo").textContent=`✓ ${targetDraw||"다음"}회 번호 줄이기 1세트 저장 완료`;
  showSaveSuccess();
  renderReductionSaved(record);
}
function reductionHistoryForExport(){
  return getReductionHistory().records.map(record=>{
    const target=sourceRows.find(row=>row.draw===record.targetDraw);
    if(!target)return {...record,result:record.result??null};
    const winning=[...target.nums],candidateSet=new Set(record.candidateNumbers||[]),winSet=new Set(winning);
    return {...record,result:{winning,bonus:target.bonus,candidateHits:winning.filter(n=>candidateSet.has(n)),candidateHitCount:winning.filter(n=>candidateSet.has(n)).length,sets:(record.sets||[]).map(item=>({numbers:[...item.numbers],savedAt:item.savedAt||null,hits:item.numbers.filter(n=>winSet.has(n)),hitCount:item.numbers.filter(n=>winSet.has(n)).length,bonusHit:item.numbers.includes(target.bonus)&&!winSet.has(target.bonus)}))}};
  });
}
function renderReduction(){
  reductionState=buildReductionState();
  const grid=$("reductionGrid");
  if(!grid) return;
  if(!reductionState){
    $("reductionSummary").textContent="당첨 데이터를 불러오는 중입니다.";
    grid.innerHTML="";
    reductionSelected=[];
    renderReductionSelection();
    return;
  }
  const s=reductionState,candidateSet=new Set(s.candidates);
  reductionSelected=reductionSelected.filter(n=>candidateSet.has(n)).slice(0,6);
  $("reductionSummary").innerHTML=`기준 ${s.baseDraw}회까지 · 후보 ${s.candidates.length}/45개<small>상위 제외: ${s.topExcluded.join(" · ")||"없음"}<br>하위 제외: ${s.bottomExcluded.join(" · ")||"없음"}</small>`;
  grid.innerHTML=s.groups.map((group,gradeIndex)=>`
    <div class="reductionGradeRow">
      <div class="reductionGradeLabel">${gradeIndex+1}등급</div>
      <div class="reductionGradeNumbers">
        ${group.nums.map(n=>{
          const counts=[s.counts.year[n],s.counts.half[n],s.counts.quarter[n]];
          const status=candidateSet.has(n)?"후보군 포함":s.topExcluded.includes(n)?"상위 제외":s.bottomExcluded.includes(n)?"하위 제외":"동률 경계 보류";
          return `<button type="button" class="reductionNum ${candidateSet.has(n)?"eligible":"ineligible"}" data-number="${n}" ${candidateSet.has(n)?"aria-pressed=\"false\"":"disabled"} aria-label="${gradeIndex+1}등급, ${n}번, 1년 ${counts[0]}회, 6개월 ${counts[1]}회, 3개월 ${counts[2]}회, ${status}" title="${gradeIndex+1}등급 · ${status} · 1년 ${counts[0]}회 / 6개월 ${counts[1]}회 / 3개월 ${counts[2]}회"><b>${n}</b><small>${counts.join("·")}</small></button>`;
        }).join("")}
      </div>
    </div>
  `).join("");
  grid.querySelectorAll(".reductionNum.eligible").forEach(button=>button.onclick=()=>toggleReductionNumber(Number(button.dataset.number)));
  renderReductionSelection();
  renderReductionSaved();
}

function renderReductionSelection(){
  const count=reductionSelected.length;
  const canFill=(reductionState?.candidates.length||0)>=6;
  $("reductionSelectionCount").textContent=`선택 ${count}/6`;
  $("reductionSelection").textContent=count?reductionSelected.join(" · "):"후보에서 6개 선택";
  $("reductionClearBtn").disabled=!count;
  $("reductionHalfBtn").disabled=!canFill||!count||count===6;
  $("reductionAutoBtn").disabled=!canFill;
  $("reductionSaveInfo").textContent="";
  const targetDraw=reductionState?.baseDraw+1;
  updateReductionSaveButton(count===6?getReductionHistory().records.find(record=>record.targetDraw===targetDraw):null);
  $("reductionGrid").querySelectorAll(".reductionNum.eligible").forEach(button=>{
    const selected=reductionSelected.includes(Number(button.dataset.number));
    button.classList.toggle("selected",selected);
    button.setAttribute("aria-pressed",String(selected));
  });
}
function toggleReductionNumber(n){
  if(!reductionState?.candidates.includes(n)) return;
  if(reductionSelected.includes(n)) reductionSelected=reductionSelected.filter(x=>x!==n);
  else if(reductionSelected.length<6) reductionSelected=[...reductionSelected,n].sort((a,b)=>a-b);
  else return;
  renderReductionSelection();
}
function randomSample(pool,count){
  const shuffled=[...pool];
  for(let i=shuffled.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
  }
  return shuffled.slice(0,count).sort((a,b)=>a-b);
}
function fillReductionRandom(keepCount){
  if(!reductionState||reductionState.candidates.length<6) return;
  const keep=keepCount?reductionSelected:[];
  const remaining=reductionState.candidates.filter(n=>!keep.includes(n));
  reductionSelected=[...keep,...randomSample(remaining,6-keep.length)].sort((a,b)=>a-b);
  renderReductionSelection();
}
function reductionCopyText(){
  if(!reductionState) return "당첨 데이터를 아직 불러오지 못했습니다.";
  const s=reductionState;
  const excluded=new Set([...s.topExcluded,...s.bottomExcluded]);
  const records=s.ranked.map(n=>({
    number:n,
    grade:s.gradeByNumber[n],
    rank:s.rankByNumber[n],
    appearances:{year:s.counts.year[n],halfYear:s.counts.half[n],threeMonths:s.counts.quarter[n]},
    status:s.candidates.includes(n)?"candidate":s.topExcluded.includes(n)?"excluded_top":s.bottomExcluded.includes(n)?"excluded_bottom":"tie_boundary_retained"
  }));
  const lines=[
    "[LOTTO 6/45 번호 추리기 자료]",
    `기준 당첨 회차: ${s.baseDraw}회 (이 회차까지의 자료로 다음 회차 후보 계산)`,
    `사용 자료: 1년 ${s.windows.year}회 · 6개월 ${s.windows.half}회 · 3개월 ${s.windows.quarter}회`,
    "정렬: 1년 출현 횟수 우선 → 동률이면 6개월 → 다시 동률이면 3개월. 세 기간 횟수가 모두 같으면 동률.",
    "등급: 세 기간의 출현 횟수 조합이 같은 번호를 한 등급으로 묶으며, 실제 데이터에 따라 등급 수가 달라집니다.",
    `제외: 상위 약 ${(s.topShare*100).toFixed(1)}% 목표 ${s.topTarget}개, 하위 약 ${(s.bottomShare*100).toFixed(1)}% 목표 ${s.bottomTarget}개. 경계 동률은 나누지 않음.`,
    `상위 제외 번호: ${s.topExcluded.join(" · ")||"없음"}`,
    `하위 제외 번호: ${s.bottomExcluded.join(" · ")||"없음"}`,
    `경계 동률로 제외하지 않은 번호: ${s.protectedTies.join(" · ")||"없음"}`,
    `후보군 (${s.candidates.length}개): ${s.candidates.join(" · ")}`,
    `현재 선택: ${reductionSelected.length?reductionSelected.join(" · "):"없음"}`,
    "",
    "번호별 순위 및 기간별 출현 횟수는 아래 구조화 JSON에 포함됩니다.",
    "[NUMBER_REDUCTION_JSON]",
    JSON.stringify({schemaVersion:2,baseDraw:s.baseDraw,windows:{year:s.windows.year,halfYear:s.windows.half,threeMonths:s.windows.quarter},sortOrder:["yearAppearances desc","halfYearAppearances desc","threeMonthAppearances desc"],gradeRule:"same year/halfYear/threeMonths appearance tuple shares one grade",cutoff:{topShare:s.topShare,bottomShare:s.bottomShare,topTarget:s.topTarget,bottomTarget:s.bottomTarget,tiesKeptWhole:true},excluded:{top:s.topExcluded,bottom:s.bottomExcluded,tieBoundaryRetained:s.protectedTies},candidates:s.candidates,selected:[...reductionSelected],ranking:records},null,2),
    "[/NUMBER_REDUCTION_JSON]"
  ];
  lines.push("", "[NUMBER_REDUCTION_HISTORY_JSON]", JSON.stringify({schemaVersion:1,records:reductionHistoryForExport()},null,2), "[/NUMBER_REDUCTION_HISTORY_JSON]");
  return lines.join("\n");
}
async function copyReductionData(){
  const text=reductionCopyText(),button=$("reductionCopyBtn");
  try{await navigator.clipboard.writeText(text);}
  catch{
    const area=document.createElement("textarea");area.value=text;area.style.position="fixed";area.style.opacity="0";document.body.appendChild(area);area.select();document.execCommand("copy");area.remove();
  }
  const old=button.textContent;button.textContent="✓ 복사 완료";setTimeout(()=>button.textContent=old,1800);
}

function countsFor(limit){
  const count=Array(46).fill(0);
  rows.slice(0,Math.min(limit,rows.length)).forEach(r=>r.nums.forEach(n=>count[n]++));
  return count;
}

function normalizedScore(count){
  const max=Math.max(...count.slice(1),1);
  return count.map((v,i)=>i===0?0:v/max);
}

function historySource(saved){return saved?.source==="gpt"?"gpt":"app";}
function completedRecommendationHistory(){
  const latestByDraw=new Map();
  for(const record of getHistory()){
    if(historySource(record)==="app"&&record.sets?.length&&sourceRows.some(r=>r.draw===record.targetDraw)){
      const previous=latestByDraw.get(record.targetDraw);
      if(!previous||(record.savedAt||"")>=(previous.savedAt||"")){
        latestByDraw.set(record.targetDraw,record);
      }
    }
  }
  return [...latestByDraw.values()];
}
function performanceFeedback(){
  const completed=completedRecommendationHistory(), multiplier=Array(46).fill(1);
  if(completed.length<PERFORMANCE_MIN_DRAWS) return {active:false,completed:completed.length,multiplier};
  const selected=Array(46).fill(0), hits=Array(46).fill(0);
  for(const h of completed){const target=sourceRows.find(r=>r.draw===h.targetDraw);if(!target)continue;const win=new Set(target.nums);for(const set of h.sets)for(const n of set){selected[n]++;if(win.has(n))hits[n]++;}}
  const totalSelected=selected.reduce((a,b)=>a+b,0), totalHits=hits.reduce((a,b)=>a+b,0), baseline=totalSelected?totalHits/totalSelected:0;
  for(let n=1;n<=45;n++){if(selected[n]<2||baseline===0)continue;const rate=hits[n]/selected[n],confidence=Math.min(1,selected[n]/10),relative=Math.max(-1,Math.min(1,(rate-baseline)/Math.max(baseline,.01)));multiplier[n]=1+relative*PERFORMANCE_MAX_ADJUST*confidence;}
  return {active:true,completed:completed.length,multiplier};
}

function recommendationWeights(){
  const s52=normalizedScore(countsFor(52)), s26=normalizedScore(countsFor(26)), s13=normalizedScore(countsFor(13));
  const mixes={
    balanced:[.30,.30,.40],
    recent:[.15,.25,.60],
    long:[.60,.25,.15]
  };
  const mix=mixes[recommendationStrategy]||mixes.balanced;
  const feedback=performanceFeedback();
  return Array.from({length:46},(_,n)=>{if(n===0)return 0;const base=1+(s52[n]*mix[0]+s26[n]*mix[1]+s13[n]*mix[2])*3;return base*feedback.multiplier[n];});
}

function rareSelectionScore(s){
  const sorted=[...s].sort((a,b)=>a-b);
  const gaps=sorted.slice(1).map((n,i)=>n-sorted[i]);
  const sum=sorted.reduce((a,b)=>a+b,0);
  const minGap=Math.min(...gaps), maxGap=Math.max(...gaps);
  const birthday=sorted.filter(n=>n<=31).length;
  const fallback=[.94746,-.00279,.02451,-.00647,-.05694];
  const c=(window.rarityModel?.coefficients?.length===5)?window.rarityModel.coefficients:fallback;
  const predictedManualShare=c[0]+c[1]*sum+c[2]*minGap+c[3]*maxGap+c[4]*birthday;
  return Math.max(0,Math.min(100,Math.round((1-predictedManualShare)*100)));
}

function rareAccept(s,rnd=Math.random){
  if(!rareMode) return true;
  const score=rareSelectionScore(s);
  return rnd() < Math.max(.08,Math.min(.95,(score-35)/55));
}

const RARITY_CDF=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1];
function rarityPercentile(s){
 const score=rareSelectionScore(s);
 const cdf=(window.rarityModel?.cdf)||RARITY_CDF;
 return Math.max(1,Math.min(99,Math.round((cdf[score]??score/100)*100)));
}
function renderRarityAnalyzer(){
 renderNumberPicker("rarityGrid","rarityNum",new Set(rarityNumbers),toggleRarityNumber);
 if(rarityNumbers.length!==6){$("rarityResult").className="rarityResult empty";$("rarityResult").textContent=rarityNumbers.length+"/6 선택 · 번호 6개를 선택하세요.";return;}
 const pct=rarityPercentile(rarityNumbers); $("rarityResult").className="rarityResult";
 $("rarityResult").innerHTML="<span class=\"rarityChosen\">선택번호<br><b>"+rarityNumbers.join(" · ")+"</b></span><strong>희소성 "+pct+"%</strong>";
}
function toggleRarityNumber(n){
 if(rarityNumbers.includes(n))rarityNumbers=rarityNumbers.filter(x=>x!==n);
 else if(rarityNumbers.length<6)rarityNumbers=[...rarityNumbers,n].sort((a,b)=>a-b);
 else{$("rarityResult").className="rarityResult rarityNotice";$("rarityResult").textContent="선택된 번호를 먼저 눌러 해제하세요.";return;}
 renderRarityAnalyzer();
}

function balancedSet(s){
  const odd=s.filter(n=>n%2).length;
  const low=s.filter(n=>n<=22).length;
  const bands=new Set(s.map(n=>Math.min(4,Math.floor((n-1)/10)))).size;
  let consecutive=0;
  for(let i=1;i<s.length;i++) if(s[i]===s[i-1]+1) consecutive++;
  return odd>=2&&odd<=4&&low>=2&&low<=4&&bands>=3&&consecutive<=1;
}

function generate(){
  if(!rows.length) analyze();
  const ex=excludes(), fixed=getIncludeNumbers();
  if(fixed.some(n=>ex.has(n))){alert("고정수와 제외수에 같은 번호가 있습니다.");return;}
  const pool=Array.from({length:45},(_,i)=>i+1).filter(n=>!ex.has(n));
  if(pool.length<6){alert("사용 가능한 번호가 부족합니다.");return;}
  const weights=recommendationWeights();
  fixed.forEach(n=>{if(!ex.has(n)) weights[n]*=3.5;});
  generated=[];
  generatedDataSnapshot=null;
  updateRecommendationSaveButtons();
  const cnt=Number($("setCount").value),seen=new Set();
  let attempts=0;
  while(generated.length<cnt&&attempts<5000){
    attempts++;
    const s=weightedPick(pool,weights,6),key=s.join(",");
    if(!seen.has(key)&&balancedSet(s)&&rareAccept(s)){seen.add(key);generated.push(s);}
  }
  while(generated.length<cnt&&attempts<20000){
    attempts++;
    const s=weightedPick(pool,weights,6),key=s.join(",");
    if(!seen.has(key)&&rareAccept(s)){seen.add(key);generated.push(s);}
  }
  if(!generated.length){renderSets();$("saveInfo").textContent="";alert("현재 고정수/제외수 조건으로 조합을 만들 수 없습니다.");return;}
  const ranked = Array.from({length:45},(_,i)=>i+1).sort((a,b)=>weights[b]-weights[a]||a-b);
  generatedDataSnapshot = {
    baseDraw: latestDrawData?.draw||rows[0]?.draw||null,
    settings: recommendationSnapshot(),
    weights: ranked.map((number,index)=>({number,weight:weights[number],rank:index+1})),
    appearances: {year:countsFor(52).slice(1),halfYear:countsFor(26).slice(1),threeMonths:countsFor(13).slice(1)},
  };
  renderSets();
  updateRecommendationSaveButtons();
  const baseDraw=generatedDataSnapshot.baseDraw;
  const label=recommendationHistoryLabel(generatedDataSnapshot);
  $("saveInfo").textContent=`${baseDraw?baseDraw+1+"회 · ":""}${label} ${generated.length}세트 저장 가능`;
}

function seededRandom(seed){
  let x=seed>>>0;
  return ()=>{x=(x*1664525+1013904223)>>>0;return x/4294967296;};
}

function historicalWeights(history,strategy){
  const countFor=n=>{const c=Array(46).fill(0);history.slice(0,n).forEach(r=>r.nums.forEach(v=>c[v]++));return c;};
  const norm=c=>{const m=Math.max(...c.slice(1),1);return c.map((v,i)=>i? v/m:0);};
  const a=norm(countFor(52)),b=norm(countFor(26)),d=norm(countFor(13));
  const mixes={balanced:[.30,.30,.40],recent:[.15,.25,.60],long:[.60,.25,.15]};
  const m=mixes[strategy]||mixes.balanced;
  return Array.from({length:46},(_,n)=>n?1+(a[n]*m[0]+b[n]*m[1]+d[n]*m[2])*3:0);
}

function seededPick(pool,weights,k,rnd){
  let p=[...pool],out=[];
  while(out.length<k&&p.length){
    const total=p.reduce((s,n)=>s+weights[n],0);
    let r=rnd()*total,chosen=p[0];
    for(const n of p){r-=weights[n];if(r<=0){chosen=n;break;}}
    out.push(chosen);p=p.filter(n=>n!==chosen);
  }
  return out.sort((a,b)=>a-b);
}

function prizeFor(set,target){
  const win=new Set(target.nums);
  const hits=set.filter(n=>win.has(n)).length;
  const bonus=set.includes(target.bonus);
  if(hits===6)return 1;
  if(hits===5&&bonus)return 2;
  if(hits===5)return 3;
  if(hits===4)return 4;
  if(hits===3)return 5;
  return 0;
}

function runBacktest(){
  const n=Number($("backtestPeriod").value);
  const chronological=[...sourceRows].sort((a,b)=>a.draw-b.draw);
  if(chronological.length<14){$("backtestResult").textContent="백테스트에 필요한 데이터가 부족합니다.";return;}
  const targets=chronological.slice(-Math.min(n,chronological.length-13));
  const totals={1:0,2:0,3:0,4:0,5:0},hitTotals=[0,0,0,0,0,0,0];
  const randomTotals={1:0,2:0,3:0,4:0,5:0},randomHits=[0,0,0,0,0,0,0];
  const details=[];
  for(const target of targets){
    const idx=chronological.findIndex(r=>r.draw===target.draw);
    const history=chronological.slice(0,idx).sort((a,b)=>b.draw-a.draw);
    const weights=historicalWeights(history,recommendationStrategy);
    const rnd=seededRandom(target.draw*7919+recommendationStrategy.length*101);
    const sets=[],seen=new Set();
    let attempts=0;
    while(sets.length<10&&attempts<5000){
      attempts++;
      const s=seededPick(Array.from({length:45},(_,i)=>i+1),weights,6,rnd),key=s.join(",");
      if(!seen.has(key)&&balancedSet(s)&&rareAccept(s,rnd)){seen.add(key);sets.push(s);}
    }
    while(sets.length<10){
      const s=seededPick(Array.from({length:45},(_,i)=>i+1),weights,6,rnd),key=s.join(",");
      if(!seen.has(key)&&rareAccept(s,rnd)){seen.add(key);sets.push(s);}
    }
    let best=0,bestPrize=0;
    for(const s of sets){
      const hits=s.filter(v=>target.nums.includes(v)).length;
      hitTotals[hits]++;
      const prize=prizeFor(s,target);
      if(prize){totals[prize]++;if(!bestPrize||prize<bestPrize)bestPrize=prize;}
      if(hits>best)best=hits;
    }
    const rr=seededRandom(target.draw*104729+17),randomSets=[],randomSeen=new Set();
    while(randomSets.length<10){
      const s=seededPick(Array.from({length:45},(_,i)=>i+1),Array(46).fill(1),6,rr),key=s.join(",");
      if(!randomSeen.has(key)){randomSeen.add(key);randomSets.push(s);}
    }
    for(const s of randomSets){
      const hits=s.filter(v=>target.nums.includes(v)).length;
      randomHits[hits]++;
      const prize=prizeFor(s,target);
      if(prize) randomTotals[prize]++;
    }
    details.push({draw:target.draw,best,bestPrize});
  }
  const labels={balanced:"종합형",recent:"최근형",long:"장기형"};
  $("backtestResult").className="";
  $("backtestResult").innerHTML=`
    <div class="backtestSummary">
      <div class="backtestMeta">${labels[recommendationStrategy]} · ${targets.length}회 × 10세트</div>
      <div class="prizeGrid">
        ${[1,2,3,4,5].map(p=>`<div><b>${p}등</b><strong>${totals[p]}회</strong></div>`).join("")}
      </div>
      <div class="hitSummary">추천전략 · 3개 ${hitTotals[3]} · 4개 ${hitTotals[4]} · 5개 ${hitTotals[5]} · 6개 ${hitTotals[6]}세트</div>
      <div class="hitSummary randomCompare">완전 무작위 · 3개 ${randomHits[3]} · 4개 ${randomHits[4]} · 5개 ${randomHits[5]} · 6개 ${randomHits[6]}세트</div>
      <div class="randomPrize">무작위 당첨 · ${[1,2,3,4,5].map(p=>`${p}등 ${randomTotals[p]}회`).join(" · ")}</div>
      <div class="backtestList">${details.slice().reverse().map(d=>`<span>${d.draw}회 <b>${d.best}개</b>${d.bestPrize?" · "+d.bestPrize+"등":""}</span>`).join("")}</div>
      <p class="hint">과거 결과를 이용한 검증이며 미래 당첨 가능성을 의미하지 않습니다.</p>
    </div>`;
}

function renderSets(hits){

  $("sets").innerHTML =
    generated.map((s,i)=>`

      <div class="set">

        <b>${i+1}.</b>

        ${s.map(n=>`
          <span class="num ${
            hits&&hits.has(n)
              ?"hit"
              :""
          }">
            ${n}
          </span>
        `).join("")}
        <span class="setRarity"><small>희소성</small><strong>${rarityPercentile(s)}%</strong></span>

      </div>

    `).join("");
}

function getHistory(){
  try{
    const v=JSON.parse(localStorage.getItem(HISTORY_KEY)||"[]");
    return Array.isArray(v)?v:[];
  }catch{return [];}
}

function saveHistory(history){
  localStorage.setItem(HISTORY_KEY,JSON.stringify(history));
}

function recommendationRoundKey(record){
  return `${record.targetDraw}:${historySource(record)}`;
}

function recommendationRecordKey(record){
  const round=recommendationRoundKey(record);
  if(historySource(record)==="gpt") return round;
  const sets=(Array.isArray(record.sets)?record.sets:[])
    .map(set=>Array.isArray(set)?set:set?.numbers).filter(set=>set?.length===6);
  const timestamp=Date.parse(record.savedAt);
  return JSON.stringify([round,Number.isFinite(timestamp)?timestamp:null,sets]);
}

function isRecommendationDeleted(record,deleted){
  return deleted.has(recommendationRoundKey(record))||deleted.has(recommendationRecordKey(record));
}

function hasNumberConditions(settings){
  return Boolean(settings?.fixed?.length||settings?.excluded?.length);
}

function recommendationHistoryLabel(record){
  if(historySource(record)==="gpt") return "GPT 직접 입력";
  if(!Array.isArray(record.settings?.fixed)||!Array.isArray(record.settings?.excluded)) return "앱 생성";
  return hasNumberConditions(record.settings)?"고정수·제외수":"종합 추천";
}

function updateRecommendationSaveButtons(){
  const snapshot=generatedDataSnapshot;
  const conditioned=hasNumberConditions(snapshot?.settings);
  $("saveBtn").disabled=!snapshot||conditioned;
  $("saveConditionedBtn").disabled=!snapshot||!conditioned;
}

async function hydrateRecommendationHistoryArchive(){
  try{
    const response=await fetch("./lotto_analysis_history.json?t="+Date.now(),{cache:"no-store"});
    if(!response.ok) return;
    const archive=await response.json();
    if(!Array.isArray(archive.records)) return;
    const deleted=new Set(JSON.parse(localStorage.getItem(HISTORY_DELETED_KEY)||"[]"));
    const history=getHistory();
    const existing=new Set(history.map(recommendationRecordKey));
    let changed=false;
    for(const record of archive.records){
      const source=record.source==="gpt"?"gpt":"app";
      const key=recommendationRecordKey(record);
      if(!record.targetDraw||isRecommendationDeleted(record,deleted)||existing.has(key)||!Array.isArray(record.sets)) continue;
      const sets=record.sets.map(set=>Array.isArray(set)?set:(set?.numbers||[])).filter(set=>set.length===6);
      if(!sets.length) continue;
      const settings=record.settings||{};
      const normalized={
        savedAt:record.savedAt||null,
        baseDraw:record.baseDraw||record.targetDraw-1,
        targetDraw:record.targetDraw,
        source,
        sets,
        result:record.result??null,
        settings:{
          strategy:settings.strategy||"balanced",
          period:settings.period==null?null:String(settings.period),
          rareMode:!!settings.rareMode,
          fixed:[...(settings.fixed||[])],
          excluded:[...(settings.excluded||[])],
          setCount:settings.setCount||sets.length,
          rarity:record.sets.map(set=>set?.rarity??null)
        }
      };
      history.push(normalized);
      existing.add(key);
      changed=true;
    }
    if(changed){
      history.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
      saveHistory(history);
    }
  }catch(error){
    console.warn("추천 기록 보관본을 불러오지 못했습니다.",error);
  }
}

function recommendationSnapshot(){
  return {
    strategy:recommendationStrategy,
    rareMode,
    period:$("period")?.value||null,
    fixed:getIncludeNumbers(),
    excluded:getExcludeNumbers(),
    setCount:Number($("setCount")?.value||generated.length),
    rarity:generated.map(s=>rarityPercentile(s))
  };
}

function recoverKnownHistory(){
  const history=getHistory();
  if(history.length || localStorage.getItem(RECOVERY_1243_KEY)) return;
  const deleted=new Set(JSON.parse(localStorage.getItem(HISTORY_DELETED_KEY)||"[]"));
  if(isRecommendationDeleted(RECOVERY_1243,deleted)) return;
  saveHistory([RECOVERY_1243]);
  localStorage.setItem(STORAGE_KEY,JSON.stringify(RECOVERY_1243));
  localStorage.setItem(RECOVERY_1243_KEY,"restored");
}

function migrateLegacySaved(){
  const old=getSaved();
  if(!old?.sets?.length) return;
  const deleted=new Set(JSON.parse(localStorage.getItem(HISTORY_DELETED_KEY)||"[]"));
  if(isRecommendationDeleted(old,deleted)) return;
  const history=getHistory();
  if(!history.some(x=>recommendationRecordKey(x)===recommendationRecordKey(old))){
    history.push({...old,settings:old.settings||null});
    history.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
    saveHistory(history);
  }
}

function saveGenerated(conditioned){
  const snapshot=generatedDataSnapshot;
  if(!snapshot||!generated.length||hasNumberConditions(snapshot.settings)!==conditioned) return;
  const {baseDraw,settings,weights}=snapshot;
  const payload={
    savedAt:new Date().toISOString(),
    baseDraw,
    targetDraw:baseDraw?baseDraw+1:null,
    source:"app",
    sets:generated.map(set=>[...set]),
    settings,
    weights
  };
  const history=getHistory();
  history.push(payload);
  history.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
  const persist=syncId=>{
    payload.syncId=syncId;
    saveHistory(history);
  };
  try{
    if(window.lottoData) window.lottoData.saveRecommendation(payload,snapshot,persist);
    else persist();
  }catch{
    $("saveInfo").textContent="저장 중 오류가 발생했습니다. 저장 기록을 확인해 주세요.";
    return;
  }
  generatedDataSnapshot=null;
  updateRecommendationSaveButtons();
  $("saveInfo").textContent=`✓ ${payload.targetDraw||"다음"}회 ${recommendationHistoryLabel(payload)} ${payload.sets.length}세트 저장 완료`;
  showSaveSuccess();
  autoCheckSaved(payload);
}

function parseManualSets(text){
  const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(!lines.length||lines.length>10)throw new Error("번호를 1~10줄로 입력하세요.");
  const sets=[],seen=new Set();
  lines.forEach((line,i)=>{
    const cleaned=line.replace(/^\s*(?:\d+\s*세트\s*[:：.]?|\d+\s*[.)])\s*/,"");
    const tokens=cleaned.split(/[\s,·，]+/).filter(Boolean);
    if(tokens.length!==6||tokens.some(x=>! /^\d+$/.test(x)))throw new Error((i+1)+"번째 줄에 1~45 번호 6개를 입력하세요.");
    const nums=tokens.map(Number).sort((a,b)=>a-b);
    if(nums.some(n=>n<1||n>45)||new Set(nums).size!==6)throw new Error((i+1)+"번째 줄에 범위 밖 번호나 중복 번호가 있습니다.");
    const key=nums.join(",");
    if(seen.has(key))throw new Error((i+1)+"번째 줄은 앞의 세트와 동일합니다.");
    seen.add(key);sets.push(nums);
  });
  return sets;
}
function saveManualSets(){
  const info=$("manualSaveInfo");
  if(!latestDrawData){info.textContent="최신 회차 데이터를 확인한 뒤 저장하세요.";return;}
  let sets;
  try{sets=parseManualSets($("manualSets").value);}
  catch(err){info.textContent=err.message;return;}
  const targetDraw=latestDrawData.draw+1,history=getHistory();
  const idx=history.findIndex(x=>x.targetDraw===targetDraw&&historySource(x)==="gpt");
  const payload={savedAt:new Date().toISOString(),baseDraw:latestDrawData.draw,targetDraw,source:"gpt",sets,settings:{strategy:"gpt",period:null,rareMode:false,fixed:[],excluded:[],setCount:sets.length,rarity:[]}};
  payload.syncId=window.lottoData?.saveRecommendation(payload,null);
  if(idx>=0)history[idx]=payload;else history.push(payload);
  history.sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
  try{saveHistory(history);}
  catch{info.textContent="기기 저장 공간을 확인하세요. 번호가 저장되지 않았습니다.";return;}
  info.textContent="✓ "+targetDraw+"회 GPT 번호 "+sets.length+"세트 저장 완료";
  autoCheckSaved(payload);
}

function getSaved(){
  try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||"null");}
  catch{return null;}
}

function prizeLabelForSaved(set,target){
  const p=prizeFor(set,target);
  return p ? `${p}등` : "미당첨";
}

function historyStrategyLabel(v){
  return ({balanced:"종합형",recent:"최근형",long:"장기형",gpt:"GPT 직접 입력"})[v]||"기록 없음";
}
function historyPeriodLabel(v){
  return ({"52":"최근 1년","26":"최근 6개월","13":"최근 3개월","10":"최근 10회","20":"최근 20회","30":"최근 30회","all":"전체"})[v]||"기록 없음";
}
function analyzeSavedRecommendation(saved,target){
  const settings=saved.settings||{},win=new Set(target.nums),excluded=new Set(settings.excluded||[]),fixed=new Set(settings.fixed||[]);
  const excludedWins=target.nums.filter(n=>excluded.has(n)),fixedWins=target.nums.filter(n=>fixed.has(n)),pickCounts=Array(46).fill(0);(saved.sets||[]).flat().forEach(n=>pickCounts[n]++);
  const coveredWins=target.nums.filter(n=>pickCounts[n]>0),missedWins=target.nums.filter(n=>pickCounts[n]===0),setHits=(saved.sets||[]).map(set=>set.filter(n=>win.has(n)).length);
  const best=Math.max(0,...setHits),avg=setHits.length?setHits.reduce((a,b)=>a+b,0)/setHits.length:0;
  const ranksByNumber=new Map((saved.weights||[]).map(item=>[item.number,item.rank]));
  const ranks=target.nums.map(n=>ranksByNumber.get(n));
  const avgRank=ranks.every(Number.isFinite)?ranks.reduce((a,b)=>a+b,0)/ranks.length:null;
  const top15=target.nums.filter((_,i)=>ranks[i]<=15),reasons=[];
  if(excludedWins.length)reasons.push(`당첨번호 중 제외수 ${excludedWins.join(" · ")} 포함`);else reasons.push("당첨번호가 제외수에 막힌 경우 없음");
  if(fixedWins.length)reasons.push(`고정수 적중 ${fixedWins.join(" · ")}`);if(missedWins.length)reasons.push(`10세트 전체에서 미포함 ${missedWins.join(" · ")}`);
  if(historySource(saved)==="app")reasons.push(avgRank===null?"추천 당시 가중치 순위 기록 없음":`추천 당시 가중치 기준 당첨번호 평균 순위 ${avgRank.toFixed(1)}위 · 상위 15위 ${top15.length}개`);
  return {excludedWins,fixedWins,coveredWins,missedWins,best,avg,avgRank,top15,reasons};
}
function savedAnalysisHtml(saved,target){
  if(!target)return "";const a=analyzeSavedRecommendation(saved,target),feedback=performanceFeedback();
  const learning=historySource(saved)==="gpt"?"GPT 직접 입력 기록 · 앱 추천 가중치 보정에 사용하지 않음":feedback.active?`누적 ${feedback.completed}회 결과를 다음 추천 가중치에 ±${Math.round(PERFORMANCE_MAX_ADJUST*100)}% 범위로 보정 중`:`누적 ${feedback.completed}회 · ${PERFORMANCE_MIN_DRAWS}회부터 다음 추천 가중치 보정 시작`;
  return `<div class="historyAnalysis"><div class="historyAnalysisTitle"><b>추천 성적 분석</b><span>최고 ${a.best}개 · 세트당 평균 ${a.avg.toFixed(1)}개</span></div>${a.reasons.map(x=>`<div class="analysisLine">${x}</div>`).join("")}<div class="analysisLearning">${learning}</div></div>`;
}
function savedHistoryCard(saved){
  const target=sourceRows.find(r=>r.draw===saved.targetDraw);
  const win=target?new Set(target.nums):null, settings=saved.settings||{};
  const dateText=saved.savedAt?new Date(saved.savedAt).toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}):"";
  return `<div class="historySwipe" data-record="${encodeURIComponent(recommendationRecordKey(saved))}"><button type="button" class="historyDelete" aria-label="${saved.targetDraw}회 기록 삭제">삭제</button><details class="historyDraw">
    <summary><span><b>${saved.targetDraw||"다음"}회</b><small>${recommendationHistoryLabel(saved)} · ${target?"대조 완료":"추첨 전"}</small></span><strong>추천 ${saved.sets.length}세트</strong></summary>
    <div class="historyDrawBody">
      <div class="historySettings">
        ${historySource(saved)==="gpt"?`<span>출처 <b>GPT 직접 입력</b></span><span>저장 <b>${dateText}</b></span>`:`<span>전략 <b>${historyStrategyLabel(settings.strategy)}</b></span><span>기간 <b>${historyPeriodLabel(settings.period)}</b></span><span>희소성 <b>${settings.rareMode?"ON":"OFF"}</b></span><span>저장 <b>${dateText}</b></span>`}
      </div>
      <div class="historyNumbers"><b>고정수</b> ${settings.fixed?.length?settings.fixed.join(" · "):"없음"}</div>
      <div class="historyNumbers"><b>제외수</b> ${settings.excluded?.length?settings.excluded.join(" · "):"없음"}</div>
      ${target?`<div class="savedWinning">당첨번호 ${target.nums.join(" · ")} + ${target.bonus}</div>`:""}
      ${target?savedAnalysisHtml(saved,target):""}\n      <div class="savedSetList">
        ${saved.sets.map((set,i)=>{
          const hit=win?set.filter(n=>win.has(n)):[];
          const bonus=target&&set.includes(target.bonus)&&!win.has(target.bonus);
          const rarity=settings.rarity?.[i];
          const result=target?`${hit.length}개 일치${bonus?" + 보너스":""} · ${prizeLabelForSaved(set,target)}`:"추첨 전";
          return `<div class="savedSetRow"><b>${i+1}.</b><span>${set.join(" · ")}</span><strong>${rarity!=null?"희소성 "+rarity+"% · ":""}${result}</strong></div>`;
        }).join("")}
      </div>
    </div>
  </details></div>`;
}
function buildGptAnalysisText(){
  const history=getHistory().sort((a,b)=>(a.targetDraw||0)-(b.targetDraw||0));
  const latest=sourceRows.slice().sort((a,b)=>b.draw-a.draw)[0]||latestDrawData;
  const weights=recommendationWeights();
  const ranked=Array.from({length:45},(_,i)=>i+1).sort((x,y)=>weights[y]-weights[x]||x-y);
  const lines=["[LOTTO 6/45 GPT 분석자료]","목적: 저장한 추천/구매 번호와 실제 당첨 결과를 비교해 추천 방식의 문제점을 분석하고 다음 회차 전략을 검토한다.","주의: 과거 통계는 다음 추첨의 개별 번호 확률을 높이지 않으며, 아래 자료는 추천 알고리즘 평가용이다.",""];
  lines.push(latest?`최신 당첨: ${latest.draw}회 / ${latest.nums.join(" · ")} + 보너스 ${latest.bonus}`:"최신 당첨: 없음");
  lines.push(`현재 전략: ${historyStrategyLabel(recommendationStrategy)} / 분석기간 ${historyPeriodLabel($("period")?.value)} / 희소성 ${rareMode?"ON":"OFF"}`);
  lines.push(`현재 가중치 상위 15개: ${ranked.slice(0,15).join(" · ")}`);
  lines.push(`저장 기록: ${history.length}건 / 결과 대조 완료 ${history.filter(h=>sourceRows.some(r=>r.draw===h.targetDraw)).length}건`,"");
  history.forEach(saved=>{
    const target=sourceRows.find(r=>r.draw===saved.targetDraw),st=saved.settings||{};
    lines.push(`--- ${saved.targetDraw||"다음"}회 · ${recommendationHistoryLabel(saved)} ---`);
    lines.push(historySource(saved)==="gpt"?"추천 당시: GPT 직접 입력 / 앱 가중치·분석기간 미적용":`추천 당시: 전략 ${historyStrategyLabel(st.strategy)} / 기간 ${historyPeriodLabel(st.period)} / 희소성 ${st.rareMode?"ON":"OFF"}`);
    lines.push(`고정수: ${st.fixed?.length?st.fixed.join(" · "):"없음"}`);
    lines.push(`제외수: ${st.excluded?.length?st.excluded.join(" · "):"없음"}`);
    (saved.sets||[]).forEach((set,i)=>lines.push(`${i+1}세트: ${set.join(" · ")}${st.rarity?.[i]!=null?` / 희소성 ${st.rarity[i]}%`:""}`));
    if(target){
      const an=analyzeSavedRecommendation(saved,target);
      lines.push(`실제 당첨: ${target.nums.join(" · ")} + 보너스 ${target.bonus}`);
      lines.push(`결과: 최고 ${an.best}개 일치 / 세트당 평균 ${an.avg.toFixed(1)}개`);
      an.reasons.forEach(x=>lines.push(`분석: ${x}`));
    }else lines.push("결과: 아직 추첨 전");
    lines.push("");
  });
  const archiveRecords=history.map(saved=>{
    const target=sourceRows.find(r=>r.draw===saved.targetDraw),st=saved.settings||{};
    const record={targetDraw:saved.targetDraw||null,baseDraw:saved.baseDraw||null,savedAt:saved.savedAt||null,source:historySource(saved),settings:{strategy:st.strategy||null,period:st.period||null,rareMode:!!st.rareMode,fixed:[...(st.fixed||[])],excluded:[...(st.excluded||[])],setCount:(saved.sets||[]).length},sets:(saved.sets||[]).map((set,i)=>({numbers:[...set],rarity:st.rarity?.[i]??null}))};
    if(target){
      const an=analyzeSavedRecommendation(saved,target);
      const winningSet=new Set(target.nums),allUsed=new Set((saved.sets||[]).flat());
      record.result={winning:[...target.nums],bonus:target.bonus,bestHits:an.best,averageHits:Number(an.avg.toFixed(1)),excludedWinning:(st.excluded||[]).filter(n=>winningSet.has(n)),missingWinning:target.nums.filter(n=>!allUsed.has(n))};
    }else record.result=saved.result??null;
    return record;
  });
  lines.push("GPT에게 요청: 위 기록에서 추천 알고리즘이 당첨번호를 놓친 원인을 구분해서 설명하고, 다음 회차에서 고정수·제외수·기간별 가중치·세트 간 번호 분산을 어떻게 조정할지 제안해줘. 실제 당첨확률이 높아진다고 단정하지 말고 추천 방식의 개선과 한계를 함께 설명해줘.","","[GITHUB_ARCHIVE_JSON]");
  lines.push(JSON.stringify({schemaVersion:1,records:archiveRecords},null,2));
  lines.push("[/GITHUB_ARCHIVE_JSON]");
  return lines.join("\n");
}
async function copyGptAnalysis(){
  const text=buildGptAnalysisText(),btn=$("gptCopyBtn");
  try{
    await navigator.clipboard.writeText(text);
    if(btn){const old=btn.textContent;btn.textContent="✓ 복사 완료";setTimeout(()=>btn.textContent=old,1800);}
  }catch{
    const ta=document.createElement("textarea");ta.value=text;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove();
    if(btn){const old=btn.textContent;btn.textContent="✓ 복사 완료";setTimeout(()=>btn.textContent=old,1800);}
  }
}

function openHistoryPath(card,root){
  for(let node=card;node&&node!==root;node=node.parentElement){
    if(node.tagName==="DETAILS") node.open=true;
  }
}

function setSavedHistoryOpen(open){
  $("savedInlineBody").hidden=!open;
  $("savedInlineToggle").classList.toggle("open",open);
  $("savedInlineToggle").setAttribute("aria-expanded",String(open));
}

function autoCheckSaved(revealRecord){
  recoverKnownHistory();
  migrateLegacySaved();
  const history=getHistory().sort((a,b)=>(b.targetDraw||0)-(a.targetDraw||0));
  const box=$("savedInline"),body=$("savedInlineBody");
  if(!box||!body)return;
  if(!history.length){box.hidden=true;setSavedHistoryOpen(false);return;}
  box.hidden=false;
  const completed=history.filter(h=>sourceRows.some(r=>r.draw===h.targetDraw)).length;
  const years=new Map();
  history.forEach(saved=>{
    const dateText=reductionRecordDate(saved);
    const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(dateText)?dateText+"T12:00:00":dateText||saved.savedAt||"");
    const fallback=new Date(saved.savedAt||Date.now());
    const year=Number.isNaN(date.getTime())?fallback.getFullYear():date.getFullYear();
    const month=Number.isNaN(date.getTime())?fallback.getMonth()+1:date.getMonth()+1;
    if(!years.has(year))years.set(year,new Map());
    const months=years.get(year);
    if(!months.has(month))months.set(month,[]);
    months.get(month).push(saved);
  });
  const grouped=[...years.entries()].sort((a,b)=>b[0]-a[0]).map(([year,months])=>{
    const yearRecords=[...months.values()].flat();
    const monthHtml=[...months.entries()].sort((a,b)=>b[0]-a[0]).map(([month,records])=>
      `<details class="historyMonthGroup"><summary><span>${month}월</span><b>${records.length}건</b><i aria-hidden="true">⌄</i></summary><div class="historyMonthBody">${records.map(savedHistoryCard).join("")}</div></details>`
    ).join("");
    return `<details class="historyYearGroup"><summary><span>${year}년</span><b>${months.size}개월 · ${yearRecords.length}건</b><i aria-hidden="true">⌄</i></summary><div class="historyYearBody">${monthHtml}</div></details>`;
  }).join("");
  body.innerHTML=`
    <div class="historyOverview"><b>연도별 저장 기록</b><span>누적 ${history.length}건 · 결과 대조 완료 ${completed}건</span></div>
    <div class="historyList">${grouped}</div>`;
  if(revealRecord){
    const key=encodeURIComponent(recommendationRecordKey(revealRecord));
    const row=[...body.querySelectorAll(".historySwipe")].find(item=>item.dataset.record===key);
    openHistoryPath(row?.querySelector(".historyDraw"),body);
    setSavedHistoryOpen(true);
  }
  bindHistorySwipe();
}

function deleteHistoryRecord(record){
  const key=recommendationRecordKey(record);
  if(key===recommendationRecordKey(RECOVERY_1243)) localStorage.setItem(RECOVERY_1243_KEY,"deleted");
  window.lottoData?.removeRecommendation(record);
  const deleted=new Set(JSON.parse(localStorage.getItem(HISTORY_DELETED_KEY)||"[]"));
  deleted.add(key);
  localStorage.setItem(HISTORY_DELETED_KEY,JSON.stringify([...deleted]));
  const history=getHistory().filter(item=>recommendationRecordKey(item)!==key);
  saveHistory(history);
  const legacy=getSaved();
  if(legacy&&recommendationRecordKey(legacy)===key) localStorage.removeItem(STORAGE_KEY);
  autoCheckSaved();
  $("saveInfo").textContent=`✓ ${record.targetDraw||"다음"}회 ${recommendationHistoryLabel(record)} 기록 삭제 완료`;
}
function bindHistorySwipe(){
  document.querySelectorAll(".historySwipe").forEach(row=>{
    const card=row.querySelector(".historyDraw"),header=card?.querySelector("summary"),del=row.querySelector(".historyDelete");
    if(!header||!del)return;
    let startX=0,startY=0,dx=0,tracking=false;
    const reset=()=>{header.style.transition="transform .22s ease";header.style.transform="translateX(0)";row.classList.remove("swiped");setTimeout(()=>header.style.transition="",230);};
    header.addEventListener("touchstart",e=>{if(e.touches.length!==1)return;startX=e.touches[0].clientX;startY=e.touches[0].clientY;dx=0;tracking=true;header.style.transition="none";},{passive:true});
    header.addEventListener("touchmove",e=>{if(!tracking)return;const x=e.touches[0].clientX-startX,y=e.touches[0].clientY-startY;if(Math.abs(y)>Math.abs(x)&&Math.abs(y)>8){tracking=false;reset();return;}dx=Math.min(0,Math.max(-88,x));header.style.transform=`translateX(${dx}px)`;},{passive:true});
    header.addEventListener("touchend",()=>{if(!tracking)return;tracking=false;header.style.transition="transform .22s ease";if(dx<-44){header.style.transform="translateX(-78px)";row.classList.add("swiped");}else reset();});
    del.onclick=()=>{
      const key=decodeURIComponent(row.dataset.record);
      const record=getHistory().find(item=>recommendationRecordKey(item)===key);
      if(record&&confirm(`${record.targetDraw||"다음"}회 ${recommendationHistoryLabel(record)} ${record.sets.length}세트를 삭제할까요?`)){
        deleteHistoryRecord(record);
      }
    };
  });
}


function check(){

  const win =
    new Set(
      $("winning")
        .value
        .split(/[,\s]+/)
        .map(Number)
        .filter(n=>n>=1&&n<=45)
    );

  const bonus =
    Number($("bonus").value);

  if(win.size!==6){

    alert("당첨번호 6개를 입력하세요.");

    return;
  }

  renderSets(win);

  $("checkResult").innerHTML =
    generated.length

      ? generated.map((s,i)=>{

          const hit =
            s.filter(
              n=>win.has(n)
            );

          const b =
            s.includes(bonus)
            &&
            !win.has(bonus);

          return `
            <div class="set">
              ${i+1}세트:
              <b>${hit.length}개 일치</b>
              ${b?" + 보너스":""}
              —
              ${hit.join(", ")||"일치 없음"}
            </div>
          `;

        }).join("")

      : `<div class="hint">
          먼저 추천 조합을 생성하세요.
        </div>`;
}


if($("reductionOpenBtn"))$("reductionOpenBtn").onclick=()=>{$("reductionPanel").hidden=false;$("reductionPanel").scrollIntoView({behavior:"smooth",block:"start"});};
if($("reductionCloseBtn"))$("reductionCloseBtn").onclick=()=>{$("reductionPanel").hidden=true;$("reductionOpenBtn").scrollIntoView({behavior:"smooth",block:"center"});};
if($("recommendToggle"))$("recommendToggle").onclick=()=>{
  const body=$("recommendBody"),open=body.hidden;
  body.hidden=!open;
  $("recommendToggle").classList.toggle("open",open);
  $("recommendToggle").setAttribute("aria-expanded",String(open));
};
if($("backtestToggle"))$("backtestToggle").onclick=()=>{
  const body=$("backtestBody"),open=body.hidden;
  body.hidden=!open;
  $("backtestToggle").classList.toggle("open",open);
  $("backtestToggle").setAttribute("aria-expanded",String(open));
};
if($("reductionToggle"))$("reductionToggle").onclick=()=>{
  const body=$("reductionBody"),open=body.hidden;
  body.hidden=!open;
  $("reductionToggle").classList.toggle("open",open);
  $("reductionToggle").setAttribute("aria-expanded",String(open));
};
if($("rarityToggle"))$("rarityToggle").onclick=()=>{
  const body=$("rarityBody"),open=body.hidden;
  body.hidden=!open;
  $("rarityToggle").classList.toggle("open",open);
  $("rarityToggle").setAttribute("aria-expanded",String(open));
};
if($("reductionClearBtn"))$("reductionClearBtn").onclick=()=>{reductionSelected=[];renderReductionSelection();};
if($("reductionSaveAllBtn"))$("reductionSaveAllBtn").onclick=saveReductionCandidateData;
if($("reductionPickSaveBtn"))$("reductionPickSaveBtn").onclick=saveReductionPick;
if($("reductionHalfBtn"))$("reductionHalfBtn").onclick=()=>fillReductionRandom(true);
if($("reductionAutoBtn"))$("reductionAutoBtn").onclick=()=>fillReductionRandom(false);
if($("reductionCopyBtn"))$("reductionCopyBtn").onclick=copyReductionData;

$("gptCopyBtn").onclick=copyGptAnalysis;

$("analyzeBtn").onclick =
  analyze;

$("reloadBtn").onclick =
  loadAutoData;

$("generateBtn").onclick =
  generate;
$("includeToggleBtn").onclick=()=>{
  const picker=$("includePicker");picker.hidden=!picker.hidden;renderIncludePicker();updateIncludeCount();
};
$("excludeToggleBtn").onclick = () => {
  const picker = $("excludePicker");
  picker.hidden = !picker.hidden;
  renderExcludePicker();
  updateExcludeCount();
};

$("saveBtn").onclick=()=>saveGenerated(false);
$("saveConditionedBtn").onclick=()=>saveGenerated(true);
if($("manualSaveBtn"))$("manualSaveBtn").onclick=saveManualSets;
$("savedInlineToggle").onclick=()=>setSavedHistoryOpen($("savedInlineBody").hidden);

$("checkForm").onsubmit=event=>{
  event.preventDefault();
  check();
};

$("clearBtn").onclick = ()=>{

  $("data").value="";

  rows=[];
  current=[];
  generated=[];

  $("grades").innerHTML =
    "데이터를 입력하고 분석하기를 누르세요.";
  $("grades").classList.add("empty");

  $("frequencyRank").innerHTML="";
  $("frequencyRank").classList.add("empty");

  $("zeroBox").innerHTML="";

  $("sets").innerHTML="";

  $("checkResult").innerHTML="";

  generatedDataSnapshot=null;
  updateRecommendationSaveButtons();
  $("saveInfo").textContent="";
};

$("period").onchange = ()=>{
  if($("data").value.trim()){
    analyze();
  }
};

const WHEEL_OPTIONS={
  period:[["52","최근 1년"],["26","최근 6개월"],["13","최근 3개월"],["10","최근 10회"],["20","최근 20회"],["30","최근 30회"],["all","전체"]],
  rank:[["52","1년"],["26","6개월"],["13","3개월"]],
  strategy:[["balanced","종합형"],["recent","최근형"],["long","장기형"]],
  count:[["5","5세트"],["10","10세트"],["20","20세트"]],
  backtest:[["10","최근 10회"],["20","최근 20회"],["30","최근 30회"]]
};
let activeWheel=null,wheelValue=null;
function wheelCurrent(type){
  if(type==="period"||type==="rank") return $("period").value;
  if(type==="strategy") return recommendationStrategy;
  if(type==="count") return $("setCount").value;
  if(type==="backtest") return $("backtestPeriod").value;
}
function openWheel(type){
  activeWheel=type;wheelValue=wheelCurrent(type);
  const titles={period:"분석 기간",rank:"출현 횟수 순위",strategy:"종합 추천",count:"추천 세트 수",backtest:"백테스트 기간"};
  $("wheelTitle").textContent=titles[type]||"선택";
  $("wheelList").innerHTML=WHEEL_OPTIONS[type].map(([v,l])=>`<div class="wheelItem" data-value="${v}">${l}</div>`).join("");
  $("wheelSheet").hidden=false;document.body.style.overflow="hidden";
  requestAnimationFrame(()=>{
    const items=[...$("wheelList").children],idx=Math.max(0,items.findIndex(x=>x.dataset.value===wheelValue));
    $("wheelList").scrollTop=idx*44;updateWheelFocus();
  });
}
function updateWheelFocus(){
  const list=$("wheelList"),idx=Math.round(list.scrollTop/44),items=[...list.children];
  items.forEach((el,i)=>el.classList.toggle("near",i!==idx));
  if(items[idx]) wheelValue=items[idx].dataset.value;
}
function closeWheel(){ $("wheelSheet").hidden=true;document.body.style.overflow="";activeWheel=null; }
function applyWheel(){
  if(!activeWheel)return;
  const label=(WHEEL_OPTIONS[activeWheel].find(x=>x[0]===wheelValue)||[])[1]||"";
  if(activeWheel==="period"||activeWheel==="rank"){$("period").value=wheelValue;analyze();}
  if(activeWheel==="strategy"){recommendationStrategy=wheelValue;$("strategyWheelBtn").querySelector("span").textContent=label;}
  if(activeWheel==="count"){$("setCount").value=wheelValue;$("setCountWheelBtn").querySelector("span").textContent=label;}
  if(activeWheel==="backtest"){$("backtestPeriod").value=wheelValue;$("backtestWheelBtn").querySelector("span").textContent=label;}
  closeWheel();
}
document.querySelectorAll("[data-wheel]").forEach(btn=>btn.onclick=()=>openWheel(btn.dataset.wheel));
$("wheelList").onscroll=updateWheelFocus;
$("wheelList").onclick=e=>{
  const item=e.target.closest(".wheelItem");
  if(!item)return;
  const items=[...$("wheelList").children];
  const idx=items.indexOf(item);
  if(idx<0)return;
  wheelValue=item.dataset.value;
  $("wheelList").scrollTo({top:idx*44,behavior:"smooth"});
  setTimeout(updateWheelFocus,220);
};
$("wheelDone").onclick=applyWheel;$("wheelCancel").onclick=closeWheel;
document.querySelector(".wheelBackdrop").onclick=closeWheel;

$("backtestBtn").onclick=runBacktest;
$("rareMode").onchange=e=>{rareMode=e.target.checked;};
$("openDrawComparison").onclick=()=>updateDrawComparison(true);
window.addEventListener("lotto-records-updated",()=>updateDrawComparison());
window.addEventListener("online",()=>loadAutoData());
window.addEventListener("pageshow",event=>{
  if(event.persisted) loadAutoData();
});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) return;
  if(Date.now()-lastDrawCheck>=30000) loadAutoData();
  else updateDrawComparison();
});



document.addEventListener("DOMContentLoaded", async () => {
  try{
    const r=await fetch("./rarity_model.json?t="+Date.now(),{cache:"no-store"});
    if(r.ok) window.rarityModel=await r.json();
  }catch(e){console.warn("희소성 모델 로드 실패",e);}
  renderExcludePicker();
  updateExcludeCount();
  renderIncludePicker();
  updateIncludeCount();
  renderRarityAnalyzer();
  loadAutoData();
});
