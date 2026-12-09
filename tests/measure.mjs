// The measurements behind the landing page's "Measured" section.
// Each of the five scripted visitors does the same thing on Little Oven Pizza, once with Tailor
// off (the baseline) and --runs times with Tailor on, with the real model. For each run:
//   distance   words of the site's text the visitor reads, in page order, before what they need
//   pointed    what they need is highlighted, or moved up with a note
//   offTarget  changes that do not serve this visitor's task (each task lists the ones that do)
//   harmful    Tailor moved the site's text so the visitor reads more before what they need,
//              or changed a choice the visitor made
//   firstMs    real time from the visitor's last move to the first change
//   tokens and cost at the model's list price
// Every run is written to results/<date>/runs.jsonl, with the summary sent to the model and its answer.
//
//   node tests/measure.mjs [--runs=10] [--only=monday]     needs OPENROUTER_API_KEY in .env.local
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { readFileSync, existsSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { chromium } from "playwright";
import { VISITORS, page$ } from "./scenarios.mjs";

const RUNS = Number(process.argv.find((a) => a.startsWith("--runs="))?.slice(7) || 10);
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const SITE = 8121;
// List prices per million tokens, from openrouter.ai/openai/gpt-4.1-mini (December 2026).
const PRICE = { "openai/gpt-4.1-mini": { in: 0.4, out: 1.6 } };

const file = new URL("../.env.local", import.meta.url);
const E = existsSync(file) ? Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()])) : {};
if (!E.OPENROUTER_API_KEY) { console.error("needs OPENROUTER_API_KEY in .env.local"); process.exit(2); }
const MODEL = E.TAILOR_MODEL || "openai/gpt-4.1-mini";
const setup = { key: E.OPENROUTER_API_KEY, router: "https://openrouter.ai/api/v1", model: MODEL };

const busy = await new Promise((r) => { const c = createConnection(SITE, "127.0.0.1"); c.on("connect", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); });
if (busy) { console.error(`Port ${SITE} is already in use.`); process.exit(2); }
const server = spawn("node", ["tools/serve.mjs", "--port", String(SITE)]);
process.on("exit", () => server.kill());
await new Promise((r) => setTimeout(r, 600));

const date = new Date().toISOString().slice(0, 10);
const dir = new URL(`../results/${date}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
const out = new URL("runs.jsonl", dir);

// Words of visible text before the target, in page order, from the top of <main>.
// Tailor's notes and panel are left out: they are counted as changes, not as the site's text.
const distance = (p, target) => p.evaluate((target) => {
  const t = document.querySelector(target);
  if (!t) return null;
  const root = document.querySelector("main") || document.body;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => {
    const el = n.parentElement;
    if (!el || el.closest(".tailor-ui, script, style, [hidden]")) return NodeFilter.FILTER_REJECT;
    const cs = getComputedStyle(el);
    return cs.display === "none" || cs.visibility === "hidden" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  } });
  let words = 0;
  for (let n; (n = w.nextNode());) {
    if (t.contains(n) || (t.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) return words;
    words += n.textContent.trim().split(/\s+/).filter(Boolean).length;
  }
  return words;
}, target);

// Highlighted itself or inside something highlighted, or inside something Tailor moved (its note sits right before it).
const pointed = (p, target) => p.evaluate((target) => {
  const t = document.querySelector(target);
  for (let el = t; el && el !== document.body; el = el.parentElement) {
    if (el.classList.contains("tailor-highlight")) return true;
    if (el.previousElementSibling?.classList.contains("tailor-note") && /Moved up/.test(el.previousElementSibling.textContent)) return true;
  }
  return false;
}, target);

const browser = await chromium.launch({ channel: "chrome", headless: true });
async function visit(v, withTailor) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(v.when);
  const now = new Date().toISOString();
  if (withTailor) await p.addInitScript(([s, n]) => localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "v", updatedAt: n, profiles: [{ id: "v", name: "visitor", key: s.key, model: s.model, router: s.router, runner: false, updatedAt: n }] })), [setup, now]);
  await p.goto(`http://127.0.0.1:${SITE}/`);
  await p.waitForFunction(() => window.tailor?.changes);
  if (withTailor) await p.waitForFunction(() => window.tailor.engine);
  const choiceBefore = await page$.fulfillment(p);
  await v.act(p);
  const choiceAfterVisitor = await page$.fulfillment(p);
  await p.mouse.move(2, 2);
  const row = { task: v.id, tailor: withTailor, model: withTailor ? MODEL : null, at: new Date().toISOString() };
  if (withTailor) {
    const t0 = Date.now();
    await p.waitForFunction(() => document.querySelector(".tailor-note") || window.tailor.error || window.tailor.sent[0]?.answer !== undefined, null, { timeout: 90000 }).catch(() => {});
    const first = Date.now() - t0;
    await p.waitForFunction(() => window.tailor.sent[0]?.answer !== undefined || window.tailor.error, null, { timeout: 60000 }).catch(() => {});
    const r = await p.evaluate(() => ({
      changes: window.tailor.changes.applied.map((a) => ({ change: a.id, choice: a.choice, reason: a.reason })),
      refused: window.tailor.changes.refused,
      sent: window.tailor.sent.map((x) => x.text), answer: window.tailor.sent[0]?.answer ?? null, error: window.tailor.error || null,
      calls: window.tailor.sent.flatMap((x) => x.calls || []),
    }));
    Object.assign(row, r, { firstMs: r.changes.length ? first : null });
    const tin = r.calls.reduce((s, c) => s + (c.tokensIn || 0), 0), tout = r.calls.reduce((s, c) => s + (c.tokensOut || 0), 0);
    const price = PRICE[MODEL];
    Object.assign(row, { tokensIn: tin, tokensOut: tout, costUsd: price ? +((tin * price.in + tout * price.out) / 1e6).toFixed(5) : null });
  }
  row.distance = await distance(p, v.target);
  row.pointed = await pointed(p, v.target);
  row.visitorChoiceKept = choiceAfterVisitor === choiceBefore || (await page$.fulfillment(p)) === choiceAfterVisitor;
  await ctx.close();
  return row;
}

const summary = {};
try {
  for (const v of VISITORS.filter((v) => !ONLY || v.id === ONLY)) {
    const base = await visit(v, false);
    appendFileSync(out, JSON.stringify(base) + "\n");
    const runs = [];
    for (let i = 1; i <= RUNS; i++) {
      const row = await visit(v, true);
      row.run = i;
      row.offTarget = row.changes.filter((c) => !v.fits.includes(`${c.change}/${c.choice}`)).map((c) => `${c.change}/${c.choice}`);
      row.harmful = row.distance > base.distance || !row.visitorChoiceKept;
      appendFileSync(out, JSON.stringify(row) + "\n");
      runs.push(row);
      console.log(`${v.id} ${i}/${RUNS}: distance ${row.distance} (without Tailor ${base.distance}), pointed ${row.pointed}, off-target ${row.offTarget.join(" ") || "none"}, harmful ${row.harmful}, first change ${row.firstMs ? (row.firstMs / 1000).toFixed(1) + " s" : "none"}${row.error ? `, error: ${row.error}` : ""}`);
    }
    const med = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
    summary[v.id] = {
      task: v.task, runs: runs.length, baselineDistance: base.distance,
      medianDistance: med(runs.map((r) => r.distance)),
      pointed: runs.filter((r) => r.pointed).length, harmful: runs.filter((r) => r.harmful).length,
      withOffTarget: runs.filter((r) => r.offTarget.length).length,
      changed: runs.filter((r) => r.changes.length).length, errors: runs.filter((r) => r.error).length,
      medianFirstMs: med(runs.map((r) => r.firstMs)),
      costUsd: +runs.reduce((s, r) => s + (r.costUsd || 0), 0).toFixed(4),
    };
  }
} finally {
  await browser.close();
  server.kill();
}
const prev = existsSync(new URL("summary.json", dir)) ? JSON.parse(readFileSync(new URL("summary.json", dir), "utf8")) : {};
writeFileSync(new URL("summary.json", dir), JSON.stringify({ ...prev, model: MODEL, tasks: { ...(prev.tasks || {}), ...summary } }, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
