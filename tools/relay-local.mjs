// Runs proxy/worker.js on this machine, the way Cloudflare would, for the tests.
//   node tools/relay-local.mjs --port 8098 --origin http://127.0.0.1:8096 [--upstream http://127.0.0.1:8097/v1]
// Without --upstream it calls OpenRouter with OPENROUTER_API_KEY from .env.local.
// GET /log lists the calls it forwarded: whether the browser sent an Authorization header, model, max_tokens.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import worker from "../proxy/worker.js";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg("--port", 8098));
const upstream = arg("--upstream", "");
const file = new URL("../.env.local", import.meta.url);
const E = existsSync(file) ? Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()])) : {};
if (!upstream && !E.OPENROUTER_API_KEY) { console.error("No --upstream and no OPENROUTER_API_KEY in .env.local"); process.exit(2); }

// The same limit Cloudflare's binding applies: calls per key per minute.
const hits = new Map();
const LIMITER = { async limit({ key }) { const now = Date.now(), h = (hits.get(key) || []).filter((t) => now - t < 60000); h.push(now); hits.set(key, h); return { success: h.length <= Number(arg("--per-minute", 20)) }; } };
const env = {
  PROVIDER_KEY: upstream ? "stub-site-key" : E.OPENROUTER_API_KEY,
  PROVIDER_URL: upstream || "https://openrouter.ai/api/v1",
  ALLOWED_ORIGINS: arg("--origin", "http://127.0.0.1:8094"),
  // By default, the network's own model, as on the real relay.
  ALLOWED_MODELS: arg("--models", readFileSync(new URL("../kit/tailor.hocon", import.meta.url), "utf8").match(/"model_name":\s*"([^"]+)"/)[1]),
  LIMITER,
};
const log = [];

createServer(async (req, res) => {
  if (req.url === "/log") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(log)); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  if (req.method === "POST") {
    try { const b = JSON.parse(body); log.push({ browserAuth: !!req.headers.authorization, model: b.model, maxTokens: b.max_tokens ?? null }); } catch {}
  }
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: req.headers, body: ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : body });
  const r = await worker.fetch(request, env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  if (!r.body) { res.end(); return; }
  for await (const c of r.body) res.write(c);
  res.end();
}).listen(port, "127.0.0.1", () => console.log(`relay on http://127.0.0.1:${port}/v1`));
