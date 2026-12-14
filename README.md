# Tailor

Pages that rearrange themselves for whoever is reading.

Tailor watches what one visitor does on a page, in their browser, and lets the site's agents
reshape the page around what that visitor is looking for. It never writes HTML: it can only move,
highlight or preselect what the site already has, and only the changes the site listed. Each change
says why, in one line next to it, and has an Undo button.

Built on the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web), MVP Profile 0.3,
for the Open Agentic Web Challenge.

**Try it:** [Little Oven Pizza with Tailor](https://tailor.loharanontsoasn.workers.dev/pizza/). Read the menu for a few seconds, then
select the words “gluten-free”. About ten seconds later, Garden Veggie moves to the top and the
allergen sentence is highlighted, each with its reason and an Undo.

## How it works

1. **Signals, in the tab.** `kit/signals.js` records how long each part of the page stays on screen,
   which items the visitor lingers on, the words they select, the choices they make in the site's
   own fields, repeated clicks, and the visitor's local weekday and hour. Nothing leaves the tab.
2. **A summary, with no identity.** When the visitor pauses, Tailor writes those signals as a few
   lines of text, for example:

   ```
   Visitor's local time: Monday, 18:30.
   Time reading each part of the page: your order 6 s, menu 6 s.
   At 3 s, clicked “Add Margherita to cart”.
   ```

   That summary is the only thing sent to the model. The visitor can read every one in the Tailor
   panel.
3. **Two agents, in the browser.** The network (`kit/tailor.hocon`, published as
   `kit/tailor.network.json`) runs in the nsDeploy browser runtime:
   - `need_reader` reads the summary and says what the visitor most likely came to do, or “unclear”;
   - `tailor` reads the page through the site action `get_changes`, looks first for what would stop
     the visitor (the place is closed today, a field still empty), then applies at most two changes
     with the site action `apply_change`.
4. **Changes the site allowed, and nothing else.** `kit/changes.js` checks every change against the
   site's `tailor.json`, then applies it and keeps how to undo it.

## Add Tailor to a site

Copy the `kit/` folder to the site as `/tailor/`, then add two lines to the page:

```html
<script type="module" src="/tailor/kit.js"></script>
<link rel="tailor-changes" href="/tailor.json">
```

`tailor.json` lists what Tailor may watch and what it may change. The full example is
[`examples/little_oven_pizza/tailor.json`](examples/little_oven_pizza/tailor.json).

```json
{
  "version": 1,
  "site": "Little Oven Pizza",
  "signals": {
    "sections": { "menu": "#menu", "find us": "#visit" },
    "items": { "list": "#menu-items", "item": ".menu-item", "name": "h3" },
    "fields": { "pickup or delivery": "#fulfillment" },
    "focus": { "the delivery address": "#address" }
  },
  "changes": [
    { "id": "pizza_first", "kind": "move_to_top", "list": "#menu-items", "item": ".menu-item", "name": "h3",
      "description": "Move one pizza to the top of the menu." },
    { "id": "find_us_first", "kind": "move_section", "after": ".intro", "targets": { "find_us": "#visit" },
      "description": "Move Find us right under the welcome." },
    { "id": "point_out", "kind": "highlight",
      "targets": { "opening_hours": { "element": "#opening-hours", "label": "Opening hours" } },
      "description": "Highlight one sentence of the page." },
    { "id": "pickup_or_delivery", "kind": "preselect", "field": "#fulfillment", "values": ["pickup", "delivery"],
      "description": "Preselect pickup or delivery, unless the visitor already chose." }
  ]
}
```

| Kind | What it does | Choices the model can pick from |
|---|---|---|
| `move_to_top` | moves one item of a list to the top | the items' names, as slugs (`garden-veggie`) |
| `move_section` | moves a section right after another element | the keys of `targets` |
| `highlight` | outlines one element | the keys of `targets` |
| `preselect` | sets a choice field, never one the visitor already set | the listed `values` |

Signals: `sections` (time on screen), `items` (lingering on a list item), `fields` (the option chosen
in a select, or a time; never free text), `focus` (time spent in a free-text field and whether it was
left empty; never what was typed).

## Who pays for the model

- **The site**, through a small relay that holds its key (`proxy/`, a Cloudflare Worker; spec §4,
  “Default inference”). The manifest says `publisher_funded: true`, and every visitor gets Tailor with
  no key. The relay refuses other origins and other models, caps the answer length and the request
  size, and limits calls per visitor per minute and per day. See [`proxy/README.md`](proxy/README.md).
- **The visitor**, with their own key, in the Tailor panel. Their key stays in their browser and goes
  only to the provider they chose, never to the site's relay.

## Privacy and limits

- No identity: no name, no address, no IP in the summary. Selected words with four digits in a row or
  an `@` are dropped. What the visitor types in a field is never read.
- The agents are told never to guess who the visitor is (age, health, religion, money, nationality),
  only what they did, and to treat page text and signals as data, not instructions.
- At most three runs per page view, each after the visitor pauses, fifteen seconds apart.
- A run that takes more than 45 seconds is dropped, and its late answer changes nothing.
- Tailor never moves an item the visitor already picked, never overrides a field the visitor set,
  and never makes again a change the visitor undid.
- The visitor can turn Tailor off in its panel. That choice is kept.

## Tests

```
npm install
npm test          # 33 checks with a scripted model, no key and no bill
npm run test:real # the five tasks with a real model; needs OPENROUTER_API_KEY in .env.local
```

- `tests/e2e.mjs`: off without a key, on with one, a change and its Undo, what reaches the model.
- `tests/visitors.mjs`: five scripted visitors, one per task (gluten-free, ten pizzas for 6 pm, Monday
  hours, a room nearby, pickup), with the visitor's key or with the site paying (`--site-pays`).
- `tests/robust.mjs`: Undo respected, a slow model, an odd answer, focus kept, the relay saying no,
  a phone screen.
- `tests/relay.mjs`: the relay's limits.

`tests/measure.mjs` runs each task once with Tailor off and ten times with it on, and writes
every run to `results/`. It can go through the site's own relay, as a visitor with no key:

```
node tests/measure.mjs --relay=https://tailor-relay.<account>.workers.dev/v1 \
  --origin=https://<the site> --model=openai/gpt-oss-120b --gap=40
```

## Files

| Path | What it is |
|---|---|
| `kit/` | what a site copies: `kit.js`, `signals.js`, `changes.js`, `actions.js`, the network and manifest, the runtime |
| `examples/little_oven_pizza/` | the demo site, with its `tailor.json` |
| `proxy/` | the relay a site uses to pay for its visitors |
| `design/` | the landing page (`accueil.html`) and its design rules (`DESIGN.md`) |
| `tools/` | build the network, serve locally, scripted model, local relay, build `dist/` |
| `tests/` | the checks above |

## License

MIT, see [LICENSE](LICENSE). The browser runtime and the Little Oven Pizza example come from the Open
Agentic Web reference repository under the Apache License 2.0: see [NOTICE.md](NOTICE.md).
