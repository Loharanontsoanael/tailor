// Builds kit/tailor.network.json from kit/tailor.hocon with the runtime's own parser and
// checks it with the runtime's validator, so the published file is what the browser loads.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const kit = path.join(path.dirname(fileURLToPath(import.meta.url)), "../kit");
const { parseHocon } = await import(path.join(kit, "runtime/hocon.js"));
const { validateNetwork, AgentNetwork } = await import(path.join(kit, "runtime/kernel.js"));

const net = parseHocon(await readFile(path.join(kit, "tailor.hocon"), "utf8"));
const v = validateNetwork(new AgentNetwork(net, "tailor"));
console.log(JSON.stringify(v, null, 1).slice(0, 600));
if (v.errors?.length) process.exit(1);
await writeFile(path.join(kit, "tailor.network.json"), JSON.stringify(net, null, 2) + "\n");
console.log("wrote kit/tailor.network.json");
