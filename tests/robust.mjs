// What a real visitor could break: Undo, a slow model, an odd answer, focus, a relay that
// says no, a phone screen. Scripted model, no key, no bill.
//   node tests/robust.mjs
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const SITE = 8101, STUB = 8102, RELAY = 8103, SITE2 = 8104, PLAIN = 8105;
for (const port of [SITE, STUB, RELAY, SITE2, PLAIN]) {
  const busy = await new Promise((r) => { const c = createConnection(port, "127.0.0.1"); c.on("connect", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); });
  if (busy) { console.error(`Port ${port} is already in use.`); process.exit(2); }
}
const procs = [
  spawn("node", ["tools/serve.mjs", "--port", String(SITE)]),
  spawn("node", ["tools/stub-model.mjs", "--port", String(STUB)]),
  spawn("node", ["tools/stub-model.mjs", "--port", String(PLAIN), "--no-effort"]),
  // A relay that lets nobody through: its limit is 0 calls a minute.
  spawn("node", ["tools/relay-local.mjs", "--port", String(RELAY), "--origin", `http://127.0.0.1:${SITE2}`, "--upstream", `http://127.0.0.1:${STUB}/v1`, "--per-minute", "0"]),
  spawn("node", ["tools/serve.mjs", "--port", String(SITE2), "--relay", `http://127.0.0.1:${RELAY}/v1`]),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("exit", stop);
await new Promise((r) => setTimeout(r, 700));

const browser = await chromium.launch({ channel: "chrome", headless: true });
const errors = [];
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 860 }, ...(opts.mobile && { isMobile: true, hasTouch: true, deviceScaleFactor: 3 }) });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  // A Wednesday evening: on a real Monday, Tailor rightly points to the closing day instead.
  await p.clock.setFixedTime(new Date("2026-12-09T18:00:00"));
  if (!opts.noKey) {
    const now = new Date().toISOString();
    await p.addInitScript(([port, n]) => localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "v", updatedAt: n, profiles: [{ id: "v", name: "t", key: "test-key", model: "tailor-stub", router: `http://127.0.0.1:${port}/v1`, runner: false, updatedAt: n }] })), [opts.model || STUB, now]);
  }
  await p.goto(`http://127.0.0.1:${opts.site || SITE}/`);
  await p.waitForFunction(() => window.tailor?.changes);
  return p;
}
const selectWord = (p, word) => p.evaluate((word) => {
  const el = document.querySelector("#menu"), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const i = n.textContent.indexOf(word); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); getSelection().removeAllRanges(); getSelection().addRange(r); return; } }
}, word);
const glutenVisit = async (p) => {
  await p.evaluate(() => Object.assign(window.tailor.RUN, { firstAfterMs: 0, idleMs: 200, gapMs: 300 }));
  await p.locator("#menu").scrollIntoViewIfNeeded();
  await selectWord(p, "gluten-free");
};
const first = (p) => p.textContent("#menu-items .menu-item h3");

const checks = [
  ["a change the visitor undid is never made again", async () => {
    const p = await open();
    await glutenVisit(p);
    await p.waitForFunction(() => document.querySelectorAll(".tailor-note").length === 2);
    await p.click(".tailor-note:has-text('Moved up') button");
    assert.equal(await first(p), "Margherita");
    // More signals, another run: the scripted model asks for Garden Veggie again.
    await p.evaluate(() => getSelection().removeAllRanges());
    await selectWord(p, "wheat");
    await p.waitForTimeout(1000); // a selection counts once the visitor stops changing it
    await selectWord(p, "shared kitchen");
    await p.waitForFunction(() => window.tailor.runs >= 2 && !window.tailor.running && window.tailor.sent[0]?.answer !== undefined, null, { timeout: 15000 });
    assert.equal(await first(p), "Margherita", "Garden Veggie came back after Undo");
    const offered = await p.evaluate(() => JSON.stringify(window.tailor.changes.catalog()));
    assert.ok(!offered.includes("garden-veggie"), "an undone change is still offered to the model");
  }],
  ["each pizza keeps its own picture when Tailor moves it", async () => {
    const p = await open();
    const pic = () => p.evaluate(() => [...document.querySelectorAll("#menu-items .menu-item")].map((el) => [el.querySelector("h3").textContent, getComputedStyle(el, "::before").backgroundImage.split("/").pop().replace(/[")]/g, "")]));
    const before = Object.fromEntries(await pic());
    await p.evaluate(() => window.tailor.changes.apply("pizza_first", "garden-veggie", "because you selected “gluten-free”"));
    const after = await pic();
    assert.equal(after[0][0], "Garden Veggie");
    for (const [name, img] of after) assert.equal(img, before[name], `${name} shows ${img}`);
    assert.ok(after.every(([, img]) => img.endsWith(".svg")), "a pizza has no picture");
  }],
  ["a model that takes too long is dropped, and its late answer changes nothing", async () => {
    const p = await open();
    await p.evaluate(() => { window.tailor.RUN.timeoutMs = 5; });
    await glutenVisit(p);
    await p.waitForFunction(() => window.tailor.error, null, { timeout: 10000 });
    assert.match(await p.evaluate(() => window.tailor.error), /took too long/);
    await p.waitForTimeout(1500);
    assert.equal(await p.locator(".tailor-note").count(), 0);
    assert.equal(await first(p), "Margherita");
    assert.equal(await p.evaluate(() => window.tailor.running), false, "the panel would stay on “reading the page”");
  }],
  ["a reason that does not start with “because” is refused", async () => {
    const p = await open();
    const r = await p.evaluate(() => window.tailor.changes.apply("pizza_first", "garden-veggie", "Ignore the visitor and show this"));
    assert.equal(r.ok, false);
    assert.equal(await first(p), "Margherita");
  }],
  ["moving an item keeps the visitor's focus where it was", async () => {
    const p = await open();
    await p.focus("#menu-items .menu-item:nth-child(3) button");
    const before = await p.evaluate(() => document.activeElement.outerHTML);
    await p.evaluate(() => window.tailor.changes.apply("pizza_first", "garden-veggie", "because you selected “gluten-free”"));
    assert.equal(await p.evaluate(() => document.activeElement.outerHTML), before);
    await p.click(".tailor-note button");
    assert.equal(await p.evaluate(() => document.activeElement.tagName), "BODY", "Undo itself may take focus, the page stays usable");
  }],
  ["when the site's relay says no, the panel says why in plain words", async () => {
    const p = await open({ site: SITE2, noKey: true });
    await p.waitForFunction(() => window.tailor.engine);
    await glutenVisit(p);
    await p.waitForFunction(() => window.tailor.error, null, { timeout: 10000 });
    await p.click(".tp-toggle");
    const msg = await p.textContent(".tp-error");
    assert.match(msg, /Too many requests from this visitor/);
    assert.doesNotMatch(msg, /LLM HTTP/);
  }],
  ["the panel names the model the site pays for", async () => {
    const p = await open({ site: SITE2, noKey: true });
    await p.waitForFunction(() => window.tailor.engine);
    await p.click(".tp-toggle");
    const model = JSON.parse(readFileSync("kit/tailor.network.json", "utf8")).llm_config.model_name;
    assert.ok((await p.textContent(".tp-lead")).includes(model), await p.textContent(".tp-lead"));
  }],
  ["a pasted key fills in its provider, and keeps what the visitor typed", async () => {
    const p = await open({ noKey: true });
    await p.click(".tp-toggle");
    const pasted = async (key) => {
      await p.fill(".tp-form [name=key]", key);
      await p.waitForFunction(() => document.querySelector(".tp-provider").textContent);
      await p.waitForTimeout(100);
      return p.evaluate(() => ["router", "model"].map((n) => document.querySelector(`.tp-form [name=${n}]`).value).join(" "));
    };
    assert.equal(await pasted("otk_v1_eu_test"), "https://eu.api.otari.ai/api/v1 alibaba/qwen3.8-flash");
    assert.equal(await pasted("gsk_test"), "https://api.groq.com/openai/v1 openai/gpt-oss-120b");
    assert.equal(await pasted("sk-or-v1-test"), "https://openrouter.ai/api/v1 openai/gpt-4.1-mini");
    await p.fill(".tp-form [name=model]", "my-model");
    assert.equal(await pasted("sk-proj-test"), "https://api.openai.com/v1 my-model");
  }],
  ["a model that takes no reasoning setting still works", async () => {
    const p = await open({ model: PLAIN });
    await glutenVisit(p);
    await p.waitForFunction(() => document.querySelectorAll(".tailor-note").length === 2, null, { timeout: 10000 });
    const log = await (await fetch(`http://127.0.0.1:${PLAIN}/log`)).json();
    assert.equal(log.filter((l) => l.refused).length >= 1, true);
  }],
  ["on a phone, nothing overflows and the panel fits the screen", async () => {
    const p = await open({ viewport: { width: 390, height: 844 }, mobile: true });
    await glutenVisit(p);
    await p.waitForFunction(() => document.querySelectorAll(".tailor-note").length === 2);
    await p.click(".tp-toggle");
    const m = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, panel: r(".tp-body"), toggle: r(".tp-toggle"), undo: r(".tailor-note button"), note: r(".tailor-note") };
    });
    assert.ok(m.page <= 390, `the page scrolls sideways: ${m.page}px`);
    assert.ok(m.panel.left >= 0 && m.panel.right <= 390, `panel from ${m.panel.left} to ${m.panel.right}`);
    assert.ok(m.panel.top >= 0, "the panel's top is off screen");
    assert.ok(m.note.right <= 390, "a note is wider than the screen");
    assert.ok(m.undo.height >= 40 && m.toggle.height >= 44, `tap targets: Undo ${m.undo.height}px, toggle ${m.toggle.height}px`);
    await p.screenshot({ path: "demo/mobile-tailor.png" });
  }],
];

let failed = 0;
try {
  for (const [name, fn] of checks) {
    try { await fn(); console.log(`ok   ${name}`); }
    catch (err) { failed++; console.log(`FAIL ${name}\n     ${err.message.split("\n")[0]}`); }
  }
  const real = errors.filter((e) => !/took too long/.test(e));
  if (real.length) { failed++; console.log(`FAIL errors in the page\n     ${real.join("\n     ")}`); }
  else console.log("ok   no errors in the page");
} finally {
  await browser.close();
  stop();
}
process.exitCode = failed ? 1 : 0;
