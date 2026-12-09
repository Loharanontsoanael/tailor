// Builds the site as it goes online, in dist/:
//   /          the landing page (design/accueil.html) and the files it really loads
//   /pizza/    Little Oven Pizza with Tailor
//   /tailor/   the kit, its runtime and its manifest
//   node tools/dist.mjs --relay https://tailor-relay.<account>.workers.dev/v1
// Without --relay, visitors need their own key.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist");
const args = process.argv.slice(2);
const relay = args.includes("--relay") ? args[args.indexOf("--relay") + 1] : "";
// --site https://tailor-xxx.pages.dev: the address shown in the landing page's two-line snippet.
const site = args.includes("--site") ? args[args.indexOf("--site") + 1].replace(/\/$/, "") : "";

// The files the landing page loads, at 1440, 1024 and 390 px (recorded from the page itself).
const LANDING = [
  "media/candidates/px-5953630.jpg", "media/tritone.jpg",
  "media/vendor/three.core.js", "media/vendor/three.module.js",
  "mock/fonts/nunito.woff2",
  "mock/img/pizza-garden-veggie.svg", "mock/img/pizza-margherita.svg", "mock/img/pizza-pepperoni.svg", "mock/img/pizza-roasted-veg.svg",
  "shots/pizza-M-klein.png", "shots/pizza-before.png",
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

let landing = await readFile(path.join(root, "design/accueil.html"), "utf8");
if (site) landing = landing.replaceAll("https://tailor.example/kit.js", `${site}/tailor/kit.js`);
await writeFile(path.join(out, "index.html"), landing);
for (const f of LANDING) await cp(path.join(root, "design", f), path.join(out, f), { recursive: true });

const pizza = path.join(out, "pizza");
await cp(path.join(root, "examples/little_oven_pizza"), pizza, { recursive: true, filter: (f) => !f.endsWith("README.md") });
const html = (await readFile(path.join(pizza, "index.html"), "utf8")).replace('href="/tailor.json"', 'href="tailor.json"');
await writeFile(path.join(pizza, "index.html"), html);

await cp(path.join(root, "kit"), path.join(out, "tailor"), { recursive: true, filter: (f) => !/tailor\.hocon$|README\.md$|\.test\./.test(f) });
const mPath = path.join(out, "tailor/agent-manifest.json");
const m = JSON.parse(await readFile(mPath, "utf8"));
if (relay) {
  m.llm_router = { base_url: relay, publisher_funded: true, mock: false, byok_router: "https://openrouter.ai/api/v1" };
  m.peer_policy.note = "Tailor contacts no other site. This site pays for the model through its relay; a visitor may use their own key instead.";
}
await writeFile(mPath, JSON.stringify(m, null, 2) + "\n");

// Other agent sites and checkers read the network files from their own origin (spec §5).
await writeFile(path.join(out, "_headers"), `/tailor/*
  Access-Control-Allow-Origin: *
  X-Content-Type-Options: nosniff
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`);
console.log(`dist/ built${relay ? `, the site pays through ${relay}` : ", visitors bring their own key"}`);
