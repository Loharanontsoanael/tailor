// The relay's limits, checked on proxy/worker.js itself, with a fake provider. No network.
//   node tests/relay.mjs
import assert from "node:assert/strict";
import worker from "../proxy/worker.js";

const SITE = "https://tailor.example";
let calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url, init, body: JSON.parse(init.body) });
  if (globalThis.providerStatus) return new Response("no", { status: globalThis.providerStatus });
  return new Response("data: {}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
};
const env = (extra = {}) => ({ PROVIDER_KEY: "site-key", PROVIDER_URL: "https://provider.example/v1", ALLOWED_ORIGINS: SITE, ALLOWED_MODELS: "openai/gpt-4.1-mini", ...extra });
const post = (body, headers = {}, e = env()) => worker.fetch(new Request("https://relay.example/v1/chat/completions", {
  method: "POST", headers: { Origin: SITE, "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
}), e);
const ok = { model: "openai/gpt-4.1-mini", messages: [{ role: "user", content: "hi" }], stream: true };

const checks = [
  ["answers the site's preflight, and refuses another origin's", async () => {
    const r = await worker.fetch(new Request("https://relay.example/v1/chat/completions", { method: "OPTIONS", headers: { Origin: SITE } }), env());
    assert.equal(r.status, 204); assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
    const bad = await worker.fetch(new Request("https://relay.example/v1/chat/completions", { method: "OPTIONS", headers: { Origin: "https://other.example" } }), env());
    assert.equal(bad.status, 403); assert.equal(bad.headers.get("Access-Control-Allow-Origin"), null);
  }],
  ["refuses a call from another site, before anything reaches the provider", async () => {
    calls = [];
    const r = await post(ok, { Origin: "https://other.example" });
    assert.equal(r.status, 403); assert.equal(calls.length, 0);
  }],
  ["sends the site's key, never the browser's", async () => {
    calls = [];
    const r = await post(ok, { Authorization: "Bearer visitor-key" });
    assert.equal(r.status, 200);
    assert.equal(calls[0].init.headers.Authorization, "Bearer site-key");
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  }],
  ["pays only for the network's model", async () => {
    calls = [];
    const r = await post({ ...ok, model: "openai/gpt-5" });
    assert.equal(r.status, 400); assert.match(await r.text(), /pays only for openai\/gpt-4.1-mini/); assert.equal(calls.length, 0);
  }],
  ["caps the answer length and drops fields the runtime does not send", async () => {
    calls = [];
    await post({ ...ok, max_tokens: 65536, temperature: 2, n: 8 });
    assert.equal(calls[0].body.max_tokens, 1000);
    assert.equal(calls[0].body.n, undefined); assert.equal(calls[0].body.temperature, undefined);
    await post({ ...ok, max_tokens: 600 });
    assert.equal(calls[1].body.max_tokens, 600);
  }],
  ["refuses a request that is too large", async () => {
    calls = [];
    const r = await post({ ...ok, messages: [{ role: "user", content: "x".repeat(40000) }] });
    assert.equal(r.status, 413); assert.equal(calls.length, 0);
  }],
  ["limits each visitor per minute, with a plain message the panel shows", async () => {
    const e = env({ LIMITER: { limit: async () => ({ success: false }) } });
    const r = await post(ok, {}, e);
    assert.equal(r.status, 429); assert.match(r.headers.get("Content-Type"), /text\/plain/);
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE, "CORS on errors too, or the browser hides the message");
  }],
  ["stops a visitor at the daily allowance", async () => {
    const store = new Map();
    const DAILY = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } };
    const e = env({ DAILY });
    let last;
    for (let i = 0; i < 61; i++) last = await post(ok, { "CF-Connecting-IP": "203.0.113.9" }, e);
    assert.equal(last.status, 429); assert.match(await last.text(), /free allowance/);
    const other = await post(ok, { "CF-Connecting-IP": "203.0.113.10" }, e);
    assert.equal(other.status, 200, "another visitor still gets through");
  }],
  ["says the allowance is used up when the site's credit runs out", async () => {
    globalThis.providerStatus = 402;
    const r = await post(ok);
    globalThis.providerStatus = 0;
    assert.equal(r.status, 429); assert.match(await r.text(), /add your own key/);
  }],
];

let failed = 0;
for (const [name, fn] of checks) {
  try { await fn(); console.log(`ok   ${name}`); }
  catch (err) { failed++; console.log(`FAIL ${name}\n     ${err.message}`); }
}
process.exitCode = failed ? 1 : 0;
