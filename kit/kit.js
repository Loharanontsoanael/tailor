// Tailor: the one script a site adds. It reads the site's tailor.json, watches what the
// visitor does in this tab, and when there is enough to go on, asks the agent network to
// rearrange the page with the changes the site allows.
//   <script type="module" src="/tailor/kit.js"></script>
//   <link rel="tailor-changes" href="/tailor.json">
import { ChangeSet } from "./changes.js";
import { SignalLog } from "./signals.js";
import { state } from "./state.js";
import { Engine } from "./runtime/engine.js";
import { TraceBus } from "./runtime/trace.js";
import { getSelectedByokProfile, loadTabByokSetup, upsertByokProfile, deleteByokProfile } from "./runtime/byok.js";

const BASE = new URL(".", import.meta.url).href.replace(/\/$/, "");
const RUN = {
  firstAfterMs: 5000,  // let the visitor look around before anything moves
  idleMs: 1500,        // run only once they pause
  minWeight: 3,        // new signals needed since the last run
  gapMs: 15000,        // between two runs
  maxRuns: 3,          // per page view
};
const DEFAULT_ROUTER = "https://openrouter.ai/api/v1";
const DEFAULT_MODEL = "openai/gpt-4.1-mini";

class Kit {
  constructor() {
    this.engine = null;
    this.runs = 0;
    this.running = false;
    this.lastRunAt = 0;
    this.weightAtLastRun = 0;
    this.timer = null;
    this.sent = [];        // what left the tab, shown in the panel
    this.error = "";
  }

  async start() {
    const link = document.querySelector('link[rel="tailor-changes"]');
    if (!link) return console.warn("Tailor: add <link rel=\"tailor-changes\" href=\"/tailor.json\"> to the page.");
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = `${BASE}/kit.css`;
    document.head.append(css);
    const config = await (await fetch(link.href, { credentials: "same-origin" })).json();
    state.changes = new ChangeSet(config);
    this.changes = state.changes; // read by the tests and the panel
    state.signals = new SignalLog(config.signals || {}).start();
    state.changes.onChange(() => { this.drawNotes(); this.drawPanel(); });
    state.signals.onSignal(() => this.schedule());
    this.mountPanel();
    if (this.setup().key) await this.connect();
  }

  setup() {
    const t = loadTabByokSetup(getSelectedByokProfile());
    return { key: t.key || "", router: t.router || DEFAULT_ROUTER, model: t.model || DEFAULT_MODEL };
  }

  async connect() {
    const s = this.setup();
    this.engine = new Engine({ originUrl: BASE, trace: new TraceBus(), sandboxWorkerUrl: `${BASE}/runtime/sandbox-worker.js`, byokKey: s.key, routerOverride: s.router, modelOverride: s.model });
    try {
      await this.engine.loadTop();
      this.error = "";
    } catch (err) {
      this.engine = null;
      this.error = `Tailor could not start: ${err.message}`;
    }
    this.drawPanel();
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    if (!this.engine || this.running || this.runs >= RUN.maxRuns) return;
    const sig = state.signals;
    if (sig.weight - this.weightAtLastRun < RUN.minWeight) return;
    const sinceLoad = performance.now() - sig.t0, sinceRun = performance.now() - this.lastRunAt;
    const wait = Math.max(RUN.idleMs, RUN.firstAfterMs - sinceLoad, this.lastRunAt ? RUN.gapMs - sinceRun : 0);
    this.timer = setTimeout(() => this.run(), wait);
  }

  async run() {
    if (!this.engine || this.running) return;
    this.running = true; this.runs++; this.lastRunAt = performance.now(); this.weightAtLastRun = state.signals.weight;
    const done = state.changes.applied.map((a) => `${a.id} ${a.choice}`).join(", ");
    const request = `Signals from one visitor on ${state.changes.site}, with no identity:\n${state.signals.summary()}${done ? `\nAlready changed: ${done}.` : ""}`;
    this.sent.unshift({ at: new Date().toLocaleTimeString(), text: request, t0: performance.now() });
    this.drawPanel();
    try {
      this.engine.resetHistory();   // each run stands alone: no chat history to pay for
      const result = await this.engine.runTurn(request);
      this.sent[0].answer = String(result?.text || "").trim().slice(0, 200);
      this.sent[0].ms = Math.round(performance.now() - this.sent[0].t0);
      // One line per model call, for timing: which agent, how long, which tools it called.
      this.sent[0].calls = [...this.engine.trace.spans.values()].filter((s) => s.kind === "model_call" && s.startedAt >= this.sent[0].t0)
        .map((s) => ({ ms: Math.round(s.durationMs || 0), tools: s.toolCalls || [] }));
      this.error = "";
    } catch (err) {
      this.error = String(err.message || err).slice(0, 240);
    } finally {
      this.running = false;
      this.drawPanel();
      this.schedule();
    }
  }

  // One line above each change: why it moved, and Undo.
  drawNotes() {
    document.querySelectorAll(".tailor-note").forEach((n) => n.remove());
    for (const a of state.changes.applied) {
      // A div, not a p: the site's own "nth-of-type" rules and tailor.json selectors stay true.
      const note = document.createElement("div");
      note.setAttribute("role", "note");
      note.className = "tailor-ui tailor-note";
      const verb = { move_to_top: "Moved up for you", move_section: "Moved up for you", highlight: "Highlighted for you", preselect: "Selected for you" }[a.kind];
      note.innerHTML = `<i aria-hidden="true"></i><span><b></b> <span class="why"></span></span><button type="button">Undo</button>`;
      note.querySelector("b").textContent = verb;
      note.querySelector(".why").textContent = a.reason;
      note.querySelector("button").onclick = () => state.changes.undo(a.n);
      note.querySelector("button").setAttribute("aria-label", `Undo: ${verb.toLowerCase()}, ${a.label}`);
      a.anchor.before(note);
    }
  }

  mountPanel() {
    const root = document.createElement("div");
    root.className = "tailor-ui tailor-panel";
    root.innerHTML = `<button type="button" class="tp-toggle" aria-expanded="false"><i aria-hidden="true"></i><span></span></button><div class="tp-body" hidden></div>`;
    document.body.append(root);
    this.panel = root;
    root.querySelector(".tp-toggle").onclick = () => {
      const body = root.querySelector(".tp-body"), open = body.hidden;
      body.hidden = !open; root.querySelector(".tp-toggle").setAttribute("aria-expanded", String(open));
      this.drawPanel();
    };
    this.drawPanel();
  }

  drawPanel() {
    if (!this.panel) return;
    const on = !!this.engine, s = this.setup();
    this.panel.classList.toggle("on", on);
    this.panel.querySelector(".tp-toggle span").textContent = on ? (this.running ? "Tailor is reading the page" : "Tailor is on") : "Tailor is off";
    const body = this.panel.querySelector(".tp-body");
    if (body.hidden) return;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const changes = state.changes?.applied || [];
    body.innerHTML = `
      <p class="tp-lead">Tailor rearranges this page for you, from what you do on it. It runs in your browser, on your own AI key. Only a short summary with no identity goes to the model you pick, and nothing goes to Tailor or to this site.</p>
      ${on ? `
        <p class="tp-h">Changes on this page</p>
        ${changes.length ? `<ul class="tp-list">${changes.map((a) => `<li>${esc(a.label)}: ${esc(a.reason)}</li>`).join("")}</ul><button type="button" class="tp-undo">Undo all</button>` : `<p class="tp-muted">None yet.</p>`}
        <p class="tp-h">Sent to ${esc(s.model)}</p>
        ${this.sent.length ? this.sent.map((x) => `<pre>${esc(x.text)}</pre>${x.answer ? `<p class="tp-muted">Answer: ${esc(x.answer)}</p>` : ""}`).join("") : `<p class="tp-muted">Nothing yet.</p>`}
        <button type="button" class="tp-off">Turn off and delete my key</button>` : `
        <form class="tp-form">
          <label>Provider URL<input name="router" value="${esc(s.router)}" required></label>
          <label>Model<input name="model" value="${esc(s.model)}" required></label>
          <label>API key<input name="key" type="password" autocomplete="off" required></label>
          <button type="submit">Turn on Tailor</button>
          <p class="tp-muted">Your key stays in this browser and is sent only to the provider above.</p>
        </form>`}
      ${this.error ? `<p class="tp-error" role="alert">${esc(this.error)}</p>` : ""}`;
    body.querySelector(".tp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      upsertByokProfile({ name: "Tailor", router: String(f.get("router")).trim(), model: String(f.get("model")).trim(), key: String(f.get("key")).trim() });
      await this.connect();
    });
    body.querySelector(".tp-undo")?.addEventListener("click", () => state.changes.undoAll());
    body.querySelector(".tp-off")?.addEventListener("click", () => {
      const p = getSelectedByokProfile();
      if (p) deleteByokProfile(p.id);
      try { for (const k of ["nsweb-byok-tab-key", "nsweb-byok-router", "nsweb-byok-model", "nsweb-byok-key"]) sessionStorage.removeItem(k); } catch {}
      this.engine = null; clearTimeout(this.timer);
      this.drawPanel();
    });
  }
}

const kit = new Kit();
window.tailor = kit;   // for tests and the browser console
kit.start().catch((err) => console.error("Tailor:", err));
