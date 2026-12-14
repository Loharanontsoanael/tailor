# The relay: a site that pays for its visitors

Without it, Tailor runs only for visitors who bring their own AI key. With it, the site
pays, and every visitor gets Tailor with no key (spec §4, "Default inference").

A static page cannot hide a key, so the key lives in this small Cloudflare Worker. The
page calls the Worker with no key; the Worker adds the site's key and forwards the call.

## What it refuses

- Calls from any origin but the site's (`ALLOWED_ORIGINS`), checked before anything else.
- Any model but the one in `kit/tailor.hocon` (`ALLOWED_MODELS`).
- Requests over 32 KB. It sets `max_tokens` to at most 1000 and drops every field the
  runtime does not send.
- More than 20 calls a minute from one visitor IP (a run is 4 calls). With the optional
  `DAILY` namespace, more than 60 calls a day.
- The browser's `Authorization` header: only the site's key reaches the provider.

When a limit is hit, the site's credit runs out, or a free plan's quota is reached, the
visitor sees a plain message in the Tailor panel and can add their own key.

The Origin check stops other web pages, not scripts. The real cap is on the provider key
itself. Any OpenAI-compatible provider works (`PROVIDER_URL`):

- Groq's free plan, with no card: `openai/gpt-oss-120b`, 100 calls a day since 14 December 2026 and 8,000 tokens
  a minute. A Tailor run is about 5 calls and 7,000 tokens, so one run a minute and 20 a day. This
  is what the demo uses.
- OpenRouter, with a key limited to a few dollars: `openai/gpt-4.1-mini` costs about a
  fifth of a cent a run, with no per-minute cap.

The relay passes on the provider's `x-ratelimit-*` headers, so the site can see how much is left.

## Put it online

1. With the provider, create a key for the relay only, with a limit if it has one.
2. In `wrangler.toml`, set `ALLOWED_ORIGINS` to the site's origin.
3. From this folder:

   ```
   npx wrangler login
   npx wrangler secret put PROVIDER_KEY
   npx wrangler deploy
   ```

4. Point the kit at it. `node tools/dist.mjs --relay https://tailor-relay.<account>.workers.dev/v1`
   writes this into `dist/tailor/agent-manifest.json`; for a site that copies `kit/`, set it in
   `kit/agent-manifest.json`:

   ```json
   "llm_router": {
     "base_url": "https://tailor-relay.<account>.workers.dev/v1",
     "publisher_funded": true,
     "mock": false,
     "byok_router": "https://openrouter.ai/api/v1"
   }
   ```

## Check it on this machine first

```
node tests/relay.mjs                          # the limits, with a fake provider
node tests/visitors.mjs --site-pays           # five visitors, no key, scripted model
node tests/visitors.mjs --site-pays --real    # the same with the real model (.env.local)
```

`tools/relay-local.mjs` runs `worker.js` the way Cloudflare does, and
`node tools/serve.mjs --relay <url>` serves the kit as a site that pays through that relay.
