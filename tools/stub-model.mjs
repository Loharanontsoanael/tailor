// A scripted stand-in for an OpenAI-compatible model, for tests without a key or a bill.
// It follows Tailor's instructions with fixed rules, so a test knows what should happen.
//   node tools/stub-model.mjs [--port 8095]   then use http://127.0.0.1:8095/v1 as the provider URL
import { createServer } from "node:http";

const port = Number(process.argv[process.argv.indexOf("--port") + 1]) || 8095;
const log = [];

// Which task the signals point to, and the changes that serve it.
const RULES = [
  { need: "find a pizza without gluten and milk", match: /gluten|allergen|milk/i, apply: [["pizza_first", "garden-veggie"], ["point_out", "allergens"]] },
  { need: "order many pizzas for a set time", match: /order time|ten pizzas|18:00|large/i, apply: [["point_out", "order_time"]] },
  { need: "check the opening hours", match: /monday|hours|open/i, apply: [["find_us_first", "find_us"], ["point_out", "opening_hours"]] },
  { need: "find somewhere to stay nearby", match: /stay|guesthouse|room|boat/i, apply: [["find_us_first", "find_us"], ["point_out", "neighbors"]] },
  { need: "collect the order themselves", match: /pickup|pick it up|collect/i, apply: [["pickup_or_delivery", "pickup"]] },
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
    return { call: ["website_apply_change", { change, choice, reason: `because you ${rule.need.replace(/^find/, "looked for").replace(/^check/, "checked")}` .slice(0, 90) }] };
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
    const { messages = [], tools = [], max_tokens } = JSON.parse(body || "{}");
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
