// Serves an example site at / and the kit at /tailor/, like a site that copied the kit in.
//   node tools/serve.mjs [example] [--port 8094]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]) || 8094;
// The example's name is the one argument that is neither a flag nor a flag's value.
const site = path.join(root, "examples", args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) || "little_oven_pizza");
const kit = path.join(root, "kit");
// --relay URL: serve the kit's manifest as a site that pays for its visitors through that relay.
const relay = args.includes("--relay") ? args[args.indexOf("--relay") + 1] : "";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let rel = decodeURIComponent(url.pathname);
  const base = rel.startsWith("/tailor/") ? kit : site;
  if (base === kit) rel = rel.slice("/tailor".length);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.join(base, rel);
  if (relay && base === kit && rel === "/agent-manifest.json") {
    const m = JSON.parse(await readFile(file, "utf8"));
    m.llm_router = { base_url: relay, publisher_funded: true, mock: false, byok_router: "https://openrouter.ai/api/v1" };
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(m)); return;
  }
  if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/  (kit at /tailor/)`));
