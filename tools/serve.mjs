// Serves an example site at / and the kit at /tailor/, like a site that copied the kit in.
//   node tools/serve.mjs [example] [--port 8094]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]) || 8094;
const site = path.join(root, "examples", args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a)) || "little_oven_pizza");
const kit = path.join(root, "kit");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let rel = decodeURIComponent(url.pathname);
  const base = rel.startsWith("/tailor/") ? kit : site;
  if (base === kit) rel = rel.slice("/tailor".length);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.join(base, rel);
  if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/  (kit at /tailor/)`));
