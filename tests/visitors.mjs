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

// Fixed day and hour for each visitor: Tuesday to Sunday the restaurant is open 12 pm to 9 pm.
const at = (day, hm) => { const d = new Date(2026, 11, 7 + ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].indexOf(day)); const [h, m] = hm.split(":"); d.setHours(+h, +m); return d; };

const page$ = {
  firstPizza: (p) => p.textContent("#menu-items .menu-item h3"),
  lit: (p, sel) => p.$eval(sel, (el) => el.classList.contains("tailor-highlight")).catch(() => false),
  visitFirst: (p) => p.evaluate(() => { let n = document.querySelector(".intro").nextElementSibling; while (n?.classList.contains("tailor-note")) n = n.nextElementSibling; return n?.id === "visit"; }),
  fulfillment: (p) => p.inputValue("#fulfillment"),
};
const select = (p, sel, word) => p.evaluate(([sel, word]) => {
  const el = document.querySelector(sel), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const i = n.textContent.indexOf(word);
    if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); getSelection().removeAllRanges(); getSelection().addRange(r); return true; }
  }
  return false;
}, [sel, word]);

const VISITORS = [
  {
    id: "gluten", task: "Gluten and milk free", when: at("tuesday", "19:10"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      await p.hover("#menu-items .menu-item:nth-child(1) .demo-note"); await p.waitForTimeout(1800);
      await p.hover("#menu-items .menu-item:nth-child(3) .demo-note"); await p.waitForTimeout(1800);
      await select(p, "#menu", "gluten-free");
    },
    async check(p) {
      const garden = (await page$.firstPizza(p)) === "Garden Veggie", note = await page$.lit(p, "#menu > p:nth-of-type(2)");
      return { ok: garden || note, detail: `Garden Veggie first: ${garden}, allergen sentence highlighted: ${note}` };
    },
  },
  {
    id: "ten", task: "Ten pizzas for 6 pm", when: at("thursday", "15:20"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      for (let i = 0; i < 6; i++) { await p.click("#menu-items .menu-item:nth-child(2) button"); await p.waitForTimeout(150); }
      for (let i = 0; i < 4; i++) { await p.click("#menu-items .menu-item:nth-child(1) button"); await p.waitForTimeout(150); }
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const time = await page$.lit(p, "label[for='order-time']");
      return { ok: time, detail: `order time highlighted: ${time}` };
    },
  },
  {
    id: "monday", task: "Monday hours", when: at("monday", "18:40"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded(); await p.waitForTimeout(2500);
      await p.click("#menu-items .menu-item:nth-child(1) button");
      await p.click("#menu-items .menu-item:nth-child(2) button");
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const hours = await page$.lit(p, "#opening-hours"), up = await page$.visitFirst(p);
      return { ok: hours || up, detail: `opening hours highlighted: ${hours}, Find us moved up: ${up}` };
    },
  },
  {
    id: "stay", task: "Stay nearby", when: at("saturday", "13:05"),
    async act(p) {
      await p.click("nav a[href='#visit']"); await p.waitForTimeout(4500);
      await select(p, "#visit", "Staying over");
    },
    async check(p) {
      const n = await page$.lit(p, "#around-note");
      return { ok: n, detail: `neighbors sentence highlighted: ${n}` };
    },
  },
  {
    id: "pickup", task: "Switch to pickup", when: at("wednesday", "19:30"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      await p.click("#menu-items .menu-item:nth-child(4) button");
      // Real keys, as a person would: the page sees a trusted change.
      await p.focus("#fulfillment"); await p.keyboard.type("D"); await p.keyboard.press("Tab");
      await p.click("#address"); await p.waitForTimeout(6000);
      await p.click("#cart-heading");
      await p.waitForTimeout(1000);
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const kept = (await page$.fulfillment(p)) === "delivery";
      const shown = (await page$.lit(p, "label[for='fulfillment']")) || (await page$.visitFirst(p)) || (await page$.lit(p, "#visit-note"));
      return { ok: kept && shown, detail: `visitor's delivery choice kept: ${kept}, pickup option or address shown: ${shown}` };
    },
  },
];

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
