import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.2.0";

const issuer = "https://token.actions.githubusercontent.com";
const audience = "supabase:lotto-645:winning-draws";
const repository = "samuraiscene-alt/-lotto645";
const workflow = repository + "/.github/workflows/update-lotto.yml@";
const testRef = "refs/heads/feat/supabase-data-sync";
const mainRef = "refs/heads/main";
const jwks = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));

type Draw = { draw: number; draw_date: string; numbers: number[]; bonus: number };

function isDraw(value: unknown): value is Draw {
  if (!value || typeof value !== "object") return false;
  const row = value as Draw;
  return Number.isInteger(row.draw) && row.draw > 0
    && typeof row.draw_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.draw_date)
    && Array.isArray(row.numbers) && row.numbers.length === 6
    && row.numbers.every((number, index) => Number.isInteger(number) && number >= 1 && number <= 45
      && (index === 0 || number > row.numbers[index - 1]))
    && Number.isInteger(row.bonus) && row.bonus >= 1 && row.bonus <= 45
    && !row.numbers.includes(row.bonus);
}

Deno.serve(async (request: Request) => {
  const reply = (status: number, body: unknown) => Response.json(body, { status });
  if (request.method !== "POST") return reply(405, { error: "POST required" });
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "GitHub token required" });

  let ref;
  let event;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), jwks, {
      issuer, audience, algorithms: ["RS256"], requiredClaims: ["exp", "iat", "sub"],
      maxTokenAge: "10 minutes",
    });
    ref = payload.ref;
    event = payload.event_name;
    const identityChecks = {
      repositoryId: String(payload.repository_id) === "1337028723",
      repositoryName: payload.repository === repository,
      workflow: payload.workflow_ref === workflow + ref,
      subject: payload.sub === "repo:" + repository + ":ref:" + ref,
    };
    const failed = Object.entries(identityChecks).filter(([, passed]) => !passed).map(([claim]) => claim);
    if (failed.length) return reply(403, { error: "Unexpected workflow identity", failed });
  } catch {
    return reply(401, { error: "Invalid GitHub token" });
  }

  const dryRun = ref === testRef && (event === "push" || event === "workflow_dispatch");
  const canWrite = ref === mainRef && (event === "schedule" || event === "workflow_dispatch");
  if (!dryRun && !canWrite) return reply(403, { error: "Unexpected branch or event" });

  let rows: Draw[];
  try {
    const body = await request.text();
    if (body.length > 16384) return reply(413, { error: "Draw payload too large" });
    const values: unknown = JSON.parse(body);
    if (!Array.isArray(values) || values.length === 0 || values.length > 52 || !values.every(isDraw)
      || new Set(values.map(row => row.draw)).size !== values.length) {
      return reply(400, { error: "Invalid draw payload" });
    }
    rows = values.map(({ draw, draw_date, numbers, bonus }) => ({ draw, draw_date, numbers, bonus }));
  } catch {
    return reply(400, { error: "Invalid draw payload" });
  }

  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!key || !baseUrl) return reply(500, { error: "Database connection not configured" });
  const url = new URL("/rest/v1/lotto_draws", baseUrl);
  url.searchParams.set("select", "draw,draw_date,numbers,bonus");
  url.searchParams.set("draw", "in.(" + rows.map(row => row.draw).join(",") + ")");
  const headers = { apikey: key, Authorization: "Bearer " + key };
  const stored = await fetch(url, { headers });
  if (!stored.ok) return reply(502, { error: "Database read failed" });
  const byDraw = new Map((await stored.json() as Draw[]).map(row => [row.draw, row]));
  for (const row of rows) {
    const saved = byDraw.get(row.draw);
    if (saved && (row.draw_date !== saved.draw_date || row.bonus !== saved.bonus
      || row.numbers.join(",") !== saved.numbers.join(","))) {
      return reply(409, { error: "Draw conflicts with stored official result", draw: row.draw });
    }
  }

  const missing = rows.filter(row => !byDraw.has(row.draw));
  if (!dryRun && missing.length) {
    url.search = "?on_conflict=draw";
    const inserted = await fetch(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(missing),
    });
    if (!inserted.ok) return reply(502, { error: "Database insert failed" });
  }
  return reply(200, { mode: dryRun ? "verify" : "sync", checked: rows.length, missing: missing.length });
});
