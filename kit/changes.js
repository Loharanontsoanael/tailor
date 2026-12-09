// The changes a site allows, read from its tailor.json, and the only code that touches the page.
// Tailor never writes HTML: it moves, highlights or preselects what the site already has,
// and every change can be undone.

export const KINDS = ["move_to_top", "move_section", "highlight", "preselect"];
const MAX_REASON = 120;

// The visitor clicked inside this item (signals.js marks it): they found it already.
const picked = (el) => !!(el.dataset.tailorPicked || el.querySelector("[data-tailor-picked]"));
const slug = (text) => String(text || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").slice(0, 60);

export class ChangeSet {
  constructor(config, doc = document) {
    if (!config || config.version !== 1 || !Array.isArray(config.changes)) throw new Error("tailor.json needs version 1 and a list of changes.");
    this.doc = doc;
    this.site = String(config.site || doc.title || "this site");
    this.defs = new Map();
    for (const def of config.changes) {
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(def.id || "")) throw new Error(`Bad change id: ${def.id}`);
      if (!KINDS.includes(def.kind)) throw new Error(`Unknown kind for ${def.id}: ${def.kind}`);
      if (this.defs.has(def.id)) throw new Error(`Duplicate change id: ${def.id}`);
      this.defs.set(def.id, def);
    }
    // Each preselect field's value as the site served it: once it differs, someone chose.
    this.initial = new Map();
    for (const def of this.defs.values()) {
      if (def.kind === "preselect") { const f = doc.querySelector(def.field); if (f) this.initial.set(def.id, f.value); }
    }
    this.applied = []; // {n, id, choice, reason, label, undo, anchor}
    this.refused = [];
    this.undone = new Set(); // "change/choice" the visitor took back: never offered again on this page view
    this.seq = 0;
    this.listeners = new Set();
  }

  static async load(url, doc = document) {
    const resp = await fetch(url, { credentials: "same-origin" });
    if (!resp.ok) throw new Error(`tailor.json ${resp.status}`);
    return new ChangeSet(await resp.json(), doc);
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.applied); }

  // The choices of one change, read from the page as it is now. Ids are stable: they come
  // from the site's own text or from the keys it wrote in tailor.json.
  choices(def) {
    const q = (sel) => this.doc.querySelector(sel);
    if (def.kind === "move_to_top") {
      const list = q(def.list);
      if (!list) return [];
      return [...list.querySelectorAll(`:scope > ${def.item}`)].map((el) => {
        const name = (def.name ? el.querySelector(def.name) : el)?.textContent.trim() || "";
        return { id: el.dataset.tailorId || slug(name), label: name, el };
      }).filter((c) => c.id);
    }
    if (def.kind === "move_section" || def.kind === "highlight") {
      return Object.entries(def.targets || {}).map(([id, t]) => {
        const sel = typeof t === "string" ? t : t.element;
        const el = q(sel);
        return el ? { id, label: (typeof t === "object" && t.label) || el.querySelector("h2,h3")?.textContent.trim() || id, el } : null;
      }).filter(Boolean);
    }
    if (def.kind === "preselect") {
      const field = q(def.field);
      if (!field) return [];
      const allowed = new Set(def.values || []);
      return [...field.options].filter((o) => allowed.has(o.value)).map((o) => ({ id: o.value, label: o.textContent.trim(), el: field }));
    }
    return [];
  }

  // What the agents may read: no element handles, only ids, labels and what each change does.
  catalog() {
    return [...this.defs.values()].map((def) => ({
      change: def.id,
      what: def.description || def.kind,
      // Only what could still change: not what the visitor already picked, not the value already set.
      choices: this.choices(def).filter((c) => this.possibleNow(def, c)).map(({ id, label }) => ({ choice: id, label })),
      applied: this.applied.filter((a) => a.id === def.id).map((a) => a.choice),
    }));
  }

  possible(def, c) {
    if (def.kind === "move_to_top") return !picked(c.el) && c.el.parentElement?.firstElementChild !== c.el;
    if (def.kind === "preselect") return c.el.value !== c.id && !c.el.dataset.tailorTouched && (this.applied.some((a) => a.id === def.id) || c.el.value === this.initial.get(def.id));
    return !this.applied.some((a) => a.id === def.id && a.choice === c.id);
  }

  possibleNow(def, c) { return !this.undone.has(`${def.id}/${c.id}`) && this.possible(def, c); }

  // The page's text near each choice, so the model can match a need to a pizza or a section.
  // Short on purpose: it goes to the model.
  details() {
    const out = {};
    for (const def of this.defs.values()) {
      for (const c of this.choices(def).filter((x) => this.possibleNow(def, x))) {
        let text = c.el.textContent.replace(/\s+/g, " ").trim().slice(0, def.kind === "move_section" ? 200 : 140);
        // A label says whether its field is still empty, never what was typed in it.
        const field = c.el.tagName === "LABEL" && c.el.htmlFor && this.doc.getElementById(c.el.htmlFor);
        if (field) text += field.tagName === "SELECT" ? ` [set to: ${field.selectedOptions[0]?.textContent.trim()}]` : field.value.trim() ? " [filled in]" : " [still empty]";
        out[`${def.id}/${c.id}`] = text;
      }
    }
    return out;
  }

  apply(id, choice, reason) {
    const res = this.tryApply(id, choice, reason);
    // Kept for the panel and the tests: what the model asked and why it was refused.
    if (!res.ok) { this.refused.push({ id, choice, reason: res.reason }); if (this.refused.length > 20) this.refused.shift(); }
    return res;
  }

  tryApply(id, choice, reason) {
    const def = this.defs.get(id);
    if (!def) return { ok: false, reason: `This site does not allow a change called ${id}.` };
    const c = this.choices(def).find((x) => x.id === choice);
    if (!c) return { ok: false, reason: `${choice} is not one of the choices for ${id}.` };
    const why = String(reason || "").replace(/\s+/g, " ").trim();
    if (!why || why.length > MAX_REASON) return { ok: false, reason: `Give a reason of 1 to ${MAX_REASON} characters, written to the visitor.` };
    if (this.applied.some((a) => a.id === id && a.choice === choice)) return { ok: false, reason: "This change is already on the page." };
    if (this.undone.has(`${id}/${choice}`)) return { ok: false, reason: "The visitor undid this change. Do not make it again." };
    if (!/^because\b/i.test(why)) return { ok: false, reason: "Start the reason with “because”, written to the visitor." };
    // Moving a node takes focus away from whatever inside it the visitor was using: give it back.
    const active = this.doc.activeElement;
    const res = this.change(def, c, id, choice, why);
    if (active && active !== this.doc.body && active.isConnected && this.doc.activeElement !== active) active.focus({ preventScroll: true });
    return res;
  }

  change(def, c, id, choice, why) {

    let undo, anchor = c.el;
    if (def.kind === "move_to_top") {
      const list = c.el.parentElement, next = c.el.nextElementSibling;
      if (list.firstElementChild === c.el) return { ok: false, reason: `${c.label} is already first.` };
      if (picked(c.el)) return { ok: false, reason: `The visitor already picked ${c.label}. Help with their next step instead.` };
      list.prepend(c.el);
      undo = () => list.insertBefore(c.el, next && next.parentElement === list ? next : null);
    } else if (def.kind === "move_section") {
      const after = this.doc.querySelector(def.after);
      if (!after) return { ok: false, reason: "The place to move it to is missing from the page." };
      if (after.nextElementSibling === c.el) return { ok: false, reason: `${c.label} is already there.` };
      const parent = c.el.parentElement, next = c.el.nextElementSibling;
      after.after(c.el);
      undo = () => parent.insertBefore(c.el, next && next.parentElement === parent ? next : null);
    } else if (def.kind === "highlight") {
      const cls = def.class || "tailor-highlight";
      if (c.el.classList.contains(cls)) return { ok: false, reason: `${c.label} is already highlighted.` };
      c.el.classList.add(cls);
      undo = () => c.el.classList.remove(cls);
    } else if (def.kind === "preselect") {
      const field = c.el, before = field.value;
      if (before === choice) return { ok: false, reason: `${c.label} is already selected.` };
      // Never override what the visitor picked themselves.
      const mine = this.applied.some((a) => a.id === id);
      if (field.dataset.tailorTouched || (!mine && field.value !== this.initial.get(id))) return { ok: false, reason: "The visitor already chose here. Leave it." };
      field.value = choice;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      undo = () => { field.value = before; field.dispatchEvent(new Event("change", { bubbles: true })); };
      anchor = field.closest("label, form, section") || field;
    }
    const entry = { n: ++this.seq, id, kind: def.kind, choice, label: c.label, reason: why, undo, anchor, el: c.el };
    this.applied.push(entry);
    this.emit();
    return { ok: true, applied: { change: id, choice, label: c.label, reason: why } };
  }

  undo(n) {
    const i = this.applied.findIndex((a) => a.n === n);
    if (i < 0) return false;
    const [entry] = this.applied.splice(i, 1);
    const active = this.doc.activeElement;
    entry.undo();
    if (active && active !== this.doc.body && active.isConnected && this.doc.activeElement !== active) active.focus({ preventScroll: true });
    this.undone.add(`${entry.id}/${entry.choice}`);
    this.emit();
    return true;
  }

  undoAll() { for (const a of [...this.applied].reverse()) this.undo(a.n); }
}
