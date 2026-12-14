// A scripted stand-in for an OpenAI-compatible model, for tests without a key or a bill.
// It follows Tailor's instructions with fixed rules, so a test knows what should happen.
//   node tools/stub-model.mjs [--port 8095]   then use http://127.0.0.1:8095/v1 as the provider URL
import { createServer } from "node:http";

const port = Number(process.argv[process.argv.indexOf("--port") + 1]) || 8095;
const log = [];
// --no-effort: refuse reasoning_effort, as models without reasoning do.
const NO_EFFORT = process.argv.includes("--no-effort");

// Which task the signals point to, and the changes that serve it.
const RULES = [
  { need: "check whether the restaurant is open today", match: /local time: Monday/, why: "because it is Monday and you started an order", apply: [["find_us_first", "find_us"], ["point_out", "opening_hours"]] },
  { need: "find out whether pickup is easier than delivery", match: /delivery address and left it empty/, why: "because you left the delivery address empty", apply: [["point_out", "pickup_or_delivery"], ["find_us_first", "find_us"]] },
  { need: "order many pizzas for a set time", match: /\((?:[5-9]|\d{2,}) times\)/, why: "because you added many pizzas", apply: [["point_out", "order_time"]] },
  { need: "find a pizza without gluten and milk", match: /gluten|allergen|milk/i, why: "because you selected “gluten-free”", apply: [["pizza_first", "garden-veggie"], ["point_out", "allergens"]] },
  { need: "find somewhere to stay nearby", match: /staying|rooms|guesthouse|boat/i, why: "because you selected “Staying over”", apply: [["point_out", "neighbors"]] },
];

function decide(messages, tools) {
  const system = messages.find((m) => m.role === "system")?.content || "";
  const user = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
  const toolMsgs = messages.filter((m) => m.role === "tool");
  const names = tools.map((t) => t.function.name);
  const rule = RULES.find((r) => r.match.test(user));
  if (/say what they most likely came to do/.test(system)) {
    return { content: rule ? `Need: ${rule.need}.\nEvidence: the signals mention it.` : "Need: unclear.\nEvidence: none." };
  }
  const called = messages.flatMap((m) => m.tool_calls || []).map((c) => c.function.name);
  if (!called.includes("need_reader") && names.includes("need_reader")) return { call: ["need_reader", { request: user.slice(0, 2000) }] };
  if (!rule) return { content: "No change" };
  if (!called.includes("website_get_changes")) return { call: ["website_get_changes", {}] };
  const applied = called.filter((n) => n === "website_apply_change").length;
  const already = /Already changed: (.*)/.exec(user)?.[1] || "";
  const todo = rule.apply.filter(([c, ch]) => !already.includes(`${c} ${ch}`));
  if (applied < todo.length) {
    const [change, choice] = todo[applied];
    return { call: ["website_apply_change", { change, choice, reason: rule.why }] };
  }
  return { content: `Changed: ${todo.map((t) => t.join(" ")).join(", ") || "nothing"}` };
}

createServer((req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, anthropic-dangerous-direct-browser-access", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
  if (req.url.endsWith("/log")) { res.writeHead(200, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify(log)); return; }
  if (!req.url.endsWith("/chat/completions")) { res.writeHead(404, cors).end(); return; }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const { messages = [], tools = [], max_tokens, reasoning_effort } = JSON.parse(body || "{}");
    if (NO_EFFORT && reasoning_effort) {
      log.push({ refused: "reasoning_effort" });
      res.writeHead(400, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: "Unrecognized request argument supplied: reasoning_effort" } }));
      return;
    }
    const d = decide(messages, tools);
    log.push({ auth: !!req.headers.authorization, maxTokens: max_tokens, tools: tools.map((t) => t.function.name), lastUser: messages.filter((m) => m.role === "user").at(-1)?.content?.slice(0, 400), decision: d });
    res.writeHead(200, { ...cors, "Content-Type": "text/event-stream" });
    const send = (o) => res.write(`data: ${JSON.stringify({ model: "tailor-stub", ...o })}\n\n`);
    if (d.call) {
      send({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call_${log.length}`, type: "function", function: { name: d.call[0], arguments: JSON.stringify(d.call[1]) } }] }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
    } else {
      send({ choices: [{ index: 0, delta: { content: d.content }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    }
    res.end("data: [DONE]\n\n");
  });
}).listen(port, "127.0.0.1", () => console.log(`stub model at http://127.0.0.1:${port}/v1`));
