// Scripted visitors for the five tasks on Little Oven Pizza. Each one acts like a person with
// one goal, then the script checks what Tailor changed: what is acceptable, what is not.
// Later the same visitors run with and without Tailor for the measurements.
//
//   node tests/visitors.mjs              scripted model (tools/stub-model.mjs), free
//   node tests/visitors.mjs --real       the model and key in .env.local (OPENROUTER_API_KEY, TAILOR_MODEL)
//   node tests/visitors.mjs --only=monday
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { chromium } from "playwright";

const REAL = process.argv.includes("--real");
// --site-pays: the visitor has no key; the site pays through proxy/worker.js run locally.
const SITE_PAYS = process.argv.includes("--site-pays");
const RELAY = 8098;
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const SITE = 8096, STUB = 8097;

function env() {
  const file = new URL("../.env.local", import.meta.url);
  if (!existsSync(file)) return {};
  return Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
}
const E = env();
if (REAL && !E.OPENROUTER_API_KEY) { console.error("--real needs OPENROUTER_API_KEY in .env.local"); process.exit(2); }
const setup = REAL
  ? { key: E.OPENROUTER_API_KEY, router: "https://openrouter.ai/api/v1", model: E.TAILOR_MODEL || "openai/gpt-4.1-mini" }
  : { key: "test-key", router: `http://127.0.0.1:${STUB}/v1`, model: "tailor-stub" };

import { VISITORS } from "./scenarios.mjs";

// A server left running on one of these ports would answer instead of ours: stop early.
import { createConnection } from "node:net";
for (const port of [SITE, STUB, RELAY]) {
  const busy = await new Promise((r) => { const c = createConnection(port, "127.0.0.1"); c.on("connect", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); });
  if (busy) { console.error(`Port ${port} is already in use: stop that server first (lsof -nP -iTCP:${port}).`); process.exit(2); }
}
const procs = [spawn("node", ["tools/serve.mjs", "--port", String(SITE), ...(SITE_PAYS ? ["--relay", `http://127.0.0.1:${RELAY}/v1`] : [])])];
if (!REAL) procs.push(spawn("node", ["tools/stub-model.mjs", "--port", String(STUB)]));
if (SITE_PAYS) procs.push(spawn("node", ["tools/relay-local.mjs", "--port", String(RELAY), "--origin", `http://127.0.0.1:${SITE}`, "--per-minute", "100", ...(REAL ? [] : ["--upstream", `http://127.0.0.1:${STUB}/v1`])]));
const stop = () => procs.forEach((x) => x.kill());
process.on("exit", stop);
await new Promise((r) => setTimeout(r, 600));

const browser = await chromium.launch({ channel: "chrome", headless: true });
const rows = [];
let relayLog = [];
try {
  for (const v of VISITORS.filter((v) => !ONLY || v.id === ONLY)) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(v.when);
    const now = new Date().toISOString();
    if (!SITE_PAYS) await p.addInitScript(([s, n]) => localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "v", updatedAt: n, profiles: [{ id: "v", name: "visitor", key: s.key, model: s.model, router: s.router, runner: false, updatedAt: n }] })), [setup, now]);
    await p.goto(`http://127.0.0.1:${SITE}/`);
    await p.waitForFunction(() => window.tailor?.engine);
    await v.act(p);
    await p.mouse.move(2, 2);
    // Real time, from the visitor's last move to the first change on the page (the page's own clock is frozen).
    const t0 = Date.now();
    await p.waitForFunction(() => document.querySelector(".tailor-note") || window.tailor.error || window.tailor.sent[0]?.answer !== undefined, null, { timeout: 90000 }).catch(() => {});
    const react = Date.now() - t0;
    await p.waitForFunction(() => window.tailor.sent[0]?.answer !== undefined || window.tailor.error, null, { timeout: 60000 }).catch(() => {});
    const run = await p.evaluate(() => ({ refused: window.tailor.changes.refused.map((r) => `${r.id}/${r.choice}: ${r.reason}`), calls: window.tailor.sent.slice().reverse().map((x) => (x.calls || []).map((c) => `${(c.ms / 1000).toFixed(1)}s ${c.tools.join("+") || "text"}`).join(", ")), ms: window.tailor.sent[0]?.ms, sent: window.tailor.sent[0]?.text, answer: window.tailor.sent[0]?.answer, error: window.tailor.error, notes: [...document.querySelectorAll(".tailor-note")].map((n) => n.textContent.replace("Undo", "").trim()) }));
    const res = await v.check(p);
    run.react = react;
    rows.push({ v, run, res });
    if (!res.ok) process.exitCode = 1;
    await ctx.close();
  }
} finally {
  if (SITE_PAYS) relayLog = await (await fetch(`http://127.0.0.1:${RELAY}/log`)).json().catch(() => []);
  await browser.close();
  stop();
}

if (SITE_PAYS) console.log(`relay calls with a browser Authorization header: ${relayLog.filter((l) => l.browserAuth).length} of ${relayLog.length}, max_tokens ${[...new Set(relayLog.map((l) => l.maxTokens))].join(", ")}`);
for (const { v, run, res } of rows) {
  console.log(`${res.ok ? "ok  " : "FAIL"} ${v.task}  (first change ${(run.react / 1000).toFixed(1)} s after the visitor's last move)`);
  console.log(`     ${res.detail}`);
  for (const n of run.notes) console.log(`     note: ${n}`);
  run.calls.forEach((c, i) => console.log(`     run ${i + 1}: ${c}`));
  for (const r of run.refused) console.log(`     refused ${r}`);
  if (run.error) console.log(`     error: ${run.error}`);
  if (!res.ok || process.argv.includes("--verbose")) console.log(`     sent:\n       ${String(run.sent).split("\n").join("\n       ")}\n     answer: ${run.answer}`);
}
