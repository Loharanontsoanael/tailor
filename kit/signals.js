// What the visitor does on the page, kept in this tab only. Nothing here is sent anywhere:
// the kit sends summary() to the model the visitor picked, and only when they turned Tailor on.
// Never read: what is typed in text fields (names, addresses), cookies, or anything outside the page.

const SECTION_MIN_MS = 4000;   // a section counts once it has been read for 4 s
const ITEM_MIN_MS = 1500;      // an item counts once the pointer or focus stayed 1.5 s
const MAX_SELECTION = 40;

export class SignalLog {
  constructor(config = {}, doc = document) {
    this.doc = doc;
    this.cfg = config;
    this.sections = new Map(); // id -> ms read
    this.items = new Map();    // label -> ms
    this.selections = [];      // short words the visitor selected
    this.events = [];          // {t, text}
    this.findInPage = 0;
    this.weight = 0;           // grows with each new meaningful signal; the kit decides when to run
    this.listeners = new Set();
    this.t0 = performance.now();
  }

  onSignal(fn) { this.listeners.add(fn); }
  bump(w = 1) { this.weight += w; for (const fn of this.listeners) fn(this.weight); }
  note(text, w = 1) {
    const same = this.events.find((e) => e.text === text);
    if (same) {
      same.times = (same.times || 1) + 1;
      // A repeat says more at 2, 5 and 10 times, not at every click.
      if ([2, 5, 10].includes(same.times)) this.bump(w);
      return;
    }
    this.events.push({ t: Math.round((performance.now() - this.t0) / 1000), text });
    if (this.events.length > 30) this.events.shift();
    this.bump(w);
  }

  start() {
    this.watchSections();
    this.watchItems();
    this.watchSelection();
    this.watchFields();
    this.watchFocus();
    this.watchClicks();
    this.doc.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { this.findInPage++; this.note("opened the browser's find in page"); }
    });
    return this;
  }

  watchSections() {
    const secs = Object.entries(this.cfg.sections || {}).map(([id, sel]) => [id, this.doc.querySelector(sel)]).filter(([, el]) => el);
    const visible = new Map();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const id = e.target.dataset.tailorSection;
        if (e.isIntersecting && e.intersectionRatio >= 0.35) visible.set(id, performance.now());
        else if (visible.has(id)) { this.addSection(id, performance.now() - visible.get(id)); visible.delete(id); }
      }
    }, { threshold: [0, 0.35, 0.7] });
    for (const [id, el] of secs) { el.dataset.tailorSection = id; io.observe(el); }
    // Count time in the sections still on screen, without waiting for them to leave.
    setInterval(() => {
      if (document.hidden) return;
      const now = performance.now();
      for (const [id, since] of visible) { this.addSection(id, now - since); visible.set(id, now); }
    }, 1000);
  }

  addSection(id, ms) {
    const before = this.sections.get(id) || 0;
    this.sections.set(id, before + ms);
    if (before < SECTION_MIN_MS && before + ms >= SECTION_MIN_MS) this.bump(1);
  }

  watchItems() {
    const it = this.cfg.items;
    if (!it) return;
    const name = (el) => (it.name ? el.querySelector(it.name) : el)?.textContent.trim();
    let cur = null, since = 0;
    const leave = () => {
      if (!cur) return;
      const label = name(cur), ms = performance.now() - since, before = this.items.get(label) || 0;
      this.items.set(label, before + ms);
      if (before < ITEM_MIN_MS && before + ms >= ITEM_MIN_MS) this.bump(1);
      cur = null;
    };
    const enter = (el) => { if (el === cur) return; leave(); cur = el; since = performance.now(); };
    this.doc.addEventListener("pointerover", (e) => { const el = e.target.closest?.(`${it.list} ${it.item}`); if (el) enter(el); else leave(); });
    this.doc.addEventListener("focusin", (e) => { const el = e.target.closest?.(`${it.list} ${it.item}`); if (el) enter(el); });
  }

  watchSelection() {
    let timer;
    this.doc.addEventListener("selectionchange", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const sel = this.doc.getSelection();
        const node = sel?.anchorNode?.parentElement;
        if (!node || node.closest("input, textarea, [contenteditable], form, .tailor-ui")) return;
        const text = sel.toString().replace(/\s+/g, " ").trim();
        if (text.length < 3 || text.length > MAX_SELECTION || /\d{4,}|@/.test(text)) return;
        if (!this.selections.includes(text)) { this.selections.push(text); this.note(`selected the words “${text}”`, 2); }
      }, 600);
    });
  }

  // Free-text fields: only that the visitor went into one and whether they left it empty.
  // What they typed is never read.
  watchFocus() {
    for (const [label, sel] of Object.entries(this.cfg.focus || {})) {
      const el = this.doc.querySelector(sel);
      if (!el) continue;
      let since = 0;
      el.addEventListener("focus", (e) => { if (e.isTrusted) since = performance.now(); });
      el.addEventListener("blur", (e) => {
        if (!e.isTrusted || !since) return;
        const s = Math.round((performance.now() - since) / 1000);
        if (s >= 2) this.note(`spent ${s} s in ${label} and left it ${el.value.trim() ? "filled in" : "empty"}`, 2);
        since = 0;
      });
    }
  }

  // Only choice fields, never free text: which option, or a time of day.
  watchFields() {
    for (const [label, sel] of Object.entries(this.cfg.fields || {})) {
      const el = this.doc.querySelector(sel);
      if (!el) continue;
      el.addEventListener("change", (e) => {
        if (!e.isTrusted) return;
        el.dataset.tailorTouched = "1";
        const value = el.tagName === "SELECT" ? el.selectedOptions[0]?.textContent.trim() : el.type === "time" ? el.value : "";
        if (value) this.note(`set ${label} to ${value}`, 2);
      });
    }
  }

  watchClicks() {
    this.doc.addEventListener("click", (e) => {
      if (!e.isTrusted || e.target.closest(".tailor-ui")) return;
      const a = e.target.closest("a[href^='#'], button");
      if (!a) return;
      a.dataset.tailorPicked = "1";
      const text = (a.getAttribute("aria-label") || a.textContent).replace(/\s+/g, " ").trim().slice(0, 60);
      if (text) this.note(`clicked “${text}”`, a.tagName === "A" ? 2 : 1);
    });
  }

  // The only thing that leaves the tab, and only to the visitor's model.
  summary() {
    const s = (ms) => `${Math.round(ms / 1000)} s`;
    const lines = [];
    const secs = [...this.sections].filter(([, ms]) => ms >= 2000).sort((a, b) => b[1] - a[1]);
    if (secs.length) lines.push(`Time reading each part of the page: ${secs.map(([id, ms]) => `${id} ${s(ms)}`).join(", ")}.`);
    const items = [...this.items].filter(([, ms]) => ms >= 800).sort((a, b) => b[1] - a[1]);
    if (items.length) lines.push(`Lingered on: ${items.map(([n, ms]) => `${n} ${s(ms)}`).join(", ")}.`);
    for (const e of this.events) lines.push(`At ${e.t} s, ${e.text}${e.times > 1 ? ` (${e.times} times)` : ""}.`);
    if (!lines.length) return "No signals yet.";
    // Day and hour on the visitor's clock, rounded to the quarter hour. No date, no time zone.
    const now = new Date(), m = Math.floor(now.getMinutes() / 15) * 15;
    lines.unshift(`Visitor's local time: ${now.toLocaleDateString("en-US", { weekday: "long" })}, ${String(now.getHours()).padStart(2, "0")}:${String(m).padStart(2, "0")}.`);
    return lines.join("\n");
  }
}
