// End-to-end check of the kit on Little Oven Pizza, with the scripted model in tools/stub-model.mjs.
// A visitor who reads the allergens and selects "gluten-free" should get Garden Veggie moved
// to the top with its reason, and Undo should put the menu back.
//   npm test
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const SITE = 8094, MODEL = 8095;
const procs = [spawn("node", ["tools/serve.mjs", "--port", String(SITE)]), spawn("node", ["tools/stub-model.mjs", "--port", String(MODEL)])];
const stop = () => procs.forEach((p) => p.kill());
process.on("exit", stop);
await new Promise((r) => setTimeout(r, 600));

const profile = {
  version: 1, selectedId: "t", updatedAt: new Date().toISOString(),
  profiles: [{ id: "t", name: "Tailor test", key: "test-key", model: "tailor-stub", router: `http://127.0.0.1:${MODEL}/v1`, runner: false, updatedAt: new Date().toISOString() }],
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (err) { results.push(`FAIL ${name}\n     ${err.message.split("\n")[0]}`); process.exitCode = 1; }
};

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  // A Wednesday evening: on a real Monday, Tailor rightly points to the closing day instead.
  await page.clock.setFixedTime(new Date("2026-12-09T18:00:00"));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  // Every 4xx, except the runtime's check that the visitor's provider is not another site's mock model.
  page.on("response", (r) => { if (r.status() >= 400 && r.url() !== `http://127.0.0.1:${MODEL}/agent-manifest.json`) errors.push(`${r.status()} ${r.url()}`); });

  await check("the page without a key shows Tailor as off and changes nothing", async () => {
    await page.goto(`http://127.0.0.1:${SITE}/`);
    await page.waitForSelector(".tailor-panel");
    assert.equal((await page.textContent(".tailor-panel .tp-toggle")).trim(), "Tailor is off");
    assert.equal(await page.textContent("#menu-items .menu-item h3"), "Margherita");
  });

  await page.addInitScript((p) => localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify(p)), profile);

  await check("with a key, Tailor turns on", async () => {
    await page.goto(`http://127.0.0.1:${SITE}/`);
    await page.waitForFunction(() => document.querySelector(".tailor-panel .tp-toggle")?.textContent.includes("on"));
  });

  await check("a visitor reading the allergens gets Garden Veggie first, with the reason", async () => {
    await page.locator("#menu").scrollIntoViewIfNeeded();
    await page.hover("#menu-items .menu-item:nth-child(3)");
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      const p = document.querySelector("#menu > p:nth-of-type(2)");
      const start = p.textContent.indexOf("gluten-free");
      const range = document.createRange();
      range.setStart(p.firstChild, start); range.setEnd(p.firstChild, start + "gluten-free".length);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    await page.waitForSelector(".tailor-note", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll(".tailor-note").length >= 2, null, { timeout: 10000 });
    assert.equal(await page.textContent("#menu-items .menu-item h3"), "Garden Veggie");
    const note = await page.textContent("#menu-items .tailor-note");
    assert.match(note, /Moved up for you/);
    assert.match(note, /because you/);
    assert.ok(await page.$("#menu > p.tailor-highlight"), "the allergen sentence is highlighted");
  });

  await check("Undo puts the menu back in the site's order", async () => {
    await page.click("#menu-items .tailor-note button");
    assert.equal(await page.textContent("#menu-items .menu-item h3"), "Margherita");
    assert.equal(await page.$$eval("#menu-items .tailor-note", (n) => n.length), 0);
  });

  await check("only a summary with no identity reaches the model, with the visitor's key", async () => {
    const log = await (await fetch(`http://127.0.0.1:${MODEL}/v1/log`)).json();
    assert.ok(log.length >= 4, `expected several model calls, got ${log.length}`);
    assert.ok(log.every((l) => l.auth), "every call carries the key");
    assert.ok(log.every((l) => Number.isInteger(l.maxTokens) && l.maxTokens <= 2000), "every call caps the answer length");
    const first = log[0].lastUser;
    assert.match(first, /Signals from one visitor on Little Oven Pizza/);
    assert.match(first, /gluten-free/);
    assert.ok(!/cookie|@/.test(first));
  });

  await check("no errors in the page", async () => {
    assert.deepEqual(errors, [], JSON.stringify(errors));
  });
} finally {
  await browser.close();
  console.log(results.join("\n"));
  stop();
}
