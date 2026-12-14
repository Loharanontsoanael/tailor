// The relay a site uses to pay for its visitors' Tailor runs (spec §4, "Default inference").
// The page is static and cannot hide a key, so the key lives here, as a Worker secret.
// Anyone can call this URL: it is public in agent-manifest.json. Hence the limits below.
//
// Secrets and settings (wrangler.toml and `wrangler secret put PROVIDER_KEY`):
//   PROVIDER_KEY     the site's provider key. Also set a credit limit on the key itself.
//   PROVIDER_URL     https://openrouter.ai/api/v1
//   ALLOWED_ORIGINS  the site's origins, comma separated
//   ALLOWED_MODELS   the models named in tailor.network.json, comma separated
//   LIMITER          a rate limit binding: calls per visitor IP per minute
//   DAILY            optional KV namespace: calls per visitor IP per day

const MAX_BODY = 32_000;     // bytes; a Tailor call is about 6 to 12 KB
const MAX_TOKENS = 1000;     // per answer; Tailor's longest answer is two tool calls
const PER_DAY = 60;          // calls per visitor IP per day, if DAILY is bound (a run is 4 calls)
const OUT_OF_ALLOWANCE = "Today's free allowance for Tailor on this site is used up. To keep going, add your own key in the Tailor panel.";

const BUSY = "Tailor has reached this site's limit for now. Try again in a minute, or add your own key in the Tailor panel.";
// The provider's quota counters, so the site owner can see how much is left.
const quota = (up) => Object.fromEntries([...up.headers].filter(([k]) => k.startsWith("x-ratelimit-") || k === "retry-after"));
const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

function cors(origin, env) {
  const ok = origin && list(env.ALLOWED_ORIGINS).includes(origin);
  return ok ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" } : { Vary: "Origin" };
}

const text = (status, msg, headers) => new Response(msg, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const h = cors(origin, env);
    if (req.method === "OPTIONS") return new Response(null, { status: h["Access-Control-Allow-Origin"] ? 204 : 403, headers: h });
    if (!h["Access-Control-Allow-Origin"]) return text(403, "This relay serves only its own site.", h);

    if (req.method === "GET" && url.pathname.endsWith("/models")) {
      return new Response(JSON.stringify({ data: list(env.ALLOWED_MODELS).map((id) => ({ id })) }), { headers: { ...h, "Content-Type": "application/json" } });
    }
    if (req.method !== "POST" || !url.pathname.endsWith("/chat/completions")) return text(404, "Not found.", h);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return text(413, "This request is too large for the site's relay.", h);
    let body;
    try { body = JSON.parse(raw); } catch { return text(400, "The request is not JSON.", h); }
    if (!list(env.ALLOWED_MODELS).includes(body.model)) return text(400, `This site pays only for ${list(env.ALLOWED_MODELS).join(", ")}.`, h);

    const ip = req.headers.get("CF-Connecting-IP") || "local";
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return text(429, "Too many requests from this visitor. Wait a minute.", h);
    }
    if (env.DAILY) {
      const day = `${new Date().toISOString().slice(0, 10)}:${ip}`;
      // If the counter store fails (its own free quota, an outage), let the call through:
      // the credit limit on the provider key is still the hard cap.
      try {
        const used = Number(await env.DAILY.get(day)) || 0;
        if (used >= PER_DAY) return text(429, OUT_OF_ALLOWANCE, h);
        await env.DAILY.put(day, String(used + 1), { expirationTtl: 172800 });
      } catch {}
    }

    const providerUrl = String(env.PROVIDER_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
    // Only the fields the runtime sends; the relay sets the length cap itself.
    const out = {
      model: body.model,
      messages: body.messages,
      stream: true,
      max_tokens: Math.min(Number.isInteger(body.max_tokens) && body.max_tokens > 0 ? body.max_tokens : MAX_TOKENS, MAX_TOKENS),
      ...(Array.isArray(body.tools) && { tools: body.tools }),
      ...(body.tool_choice && { tool_choice: body.tool_choice }),
    };
    // OpenRouter takes reasoning.effort; others take reasoning_effort, and some refuse "minimal".
    const effort = body.reasoning?.effort || body.reasoning_effort;
    if (["minimal", "low", "medium", "high"].includes(effort)) {
      if (providerUrl.includes("openrouter.ai")) out.reasoning = { effort };
      else out.reasoning_effort = effort === "minimal" ? "low" : effort;
    }
    let up;
    try {
      // Never the browser's Authorization header: only the site's key.
      up = await fetch(`${providerUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${String(env.PROVIDER_KEY || "").trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify(out),
      });
    } catch {
      return text(502, "The site's AI provider did not answer.", h);
    }
    // 402: the site's credit is spent. 429: a free plan's quota is reached.
    if (up.status === 402) return text(429, OUT_OF_ALLOWANCE, h);
    if (up.status === 429) return text(429, BUSY, { ...h, ...quota(up) });
    if (!up.ok) return text(up.status >= 500 ? 502 : up.status, `The site's AI provider refused the call (HTTP ${up.status}).`, h);
    return new Response(up.body, { status: 200, headers: { ...h, ...quota(up), "Content-Type": up.headers.get("Content-Type") || "text/event-stream", "Cache-Control": "no-store" } });
  },
};
