// The two site actions Tailor's agents can call, as website_get_changes and website_apply_change.
// The runtime checks the arguments against inputSchema; ChangeSet checks them against tailor.json.
import { state } from "./state.js";

export function registerActions(actions) {
  const changes = state.changes;
  if (!changes) throw new Error("Tailor's change set is not loaded.");
  const ids = [...changes.defs.keys()];
  const choices = [...new Set([...changes.defs.values()].flatMap((d) => changes.choices(d).map((c) => c.id)))];

  actions.register({
    name: "get_changes",
    description: "Read the changes this site allows on its page, the choices of each, which are already applied, and the page's text for each choice. Call it before applying anything.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ site: changes.site, changes: changes.catalog(), text: changes.details() }),
  });

  actions.register({
    name: "apply_change",
    description: "Apply one allowed change to the page for this visitor. The page shows the reason next to the change with an Undo button. Returns ok false with a reason when the site refuses.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["change", "choice", "reason"],
      properties: {
        change: { type: "string", enum: ids, description: "A change id from website_get_changes." },
        choice: { type: "string", enum: choices.length ? choices : ["none"], description: "One of that change's choices." },
        reason: { type: "string", minLength: 1, maxLength: 120, description: "Why, written to the visitor and based only on their signals, starting with “because you” or “because it is”. Examples: because you selected “gluten-free” and read the allergens. because it is Monday and you started an order." },
      },
    },
    execute: ({ change, choice, reason }) => state.open ? changes.apply(change, choice, reason) : { ok: false, reason: "This run has ended. Change nothing more." },
  });
}
