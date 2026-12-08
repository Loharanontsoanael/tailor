// Maquette figée : ?dir=A|B|C montre la page après adaptation, sans paramètre = page d'origine.
const qs = new URLSearchParams(location.search);
const dir = qs.get("dir");
// ?acc=hex&ink=hex : essayer une autre couleur pour la couche Tailor
if (qs.get("acc")) document.documentElement.style.setProperty("--t-acc", "#" + qs.get("acc"));
if (qs.get("ink")) document.documentElement.style.setProperty("--t-ink", "#" + qs.get("ink"));
// ?neutre=1 : la pizzeria en blanc et gris, pour que le bleu de Tailor soit la seule couleur de la page d'accueil
if (qs.get("neutre")) {
  const n = { paper: "#f5f5f6", "paper-deep": "#ededef", surface: "#ffffff", ink: "#16171b", "ink-soft": "#4b4e57", muted: "#6b6e76",
    line: "#e6e6e8", "line-strong": "#d4d4d8", "ok-ink": "#16171b", "ok-bg": "#ededef", "ok-line": "#e6e6e8", brand: "#16171b", "brand-dark": "#000000", "brand-soft": "#ededef", veg: "#4b4e57" };
  if (qs.get("neutre") === "blanc") Object.assign(n, { paper: "#ffffff" });
  for (const [k, v] of Object.entries(n)) document.documentElement.style.setProperty("--" + k, v);
}
if (qs.get("epure")) document.documentElement.classList.add("epure");
if (qs.get("bar") === "ligne") document.documentElement.classList.add("ligne");
const ids = ["margherita", "pepperoni", "garden", "vegan"];
const list = document.querySelector("#menu-items");
const items = [...list.children];
items.forEach((el, i) => { el.dataset.id = ids[i]; });
document.documentElement.dataset.dir = dir === "MA" ? "M" : (dir || "before");
if (dir === "MA") document.documentElement.classList.add("amber");

const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html) n.innerHTML = html;
  return n;
};

const why = "You opened the allergens on three pizzas and searched for “gluten”.";

if (dir) {
  const garden = items[2];
  garden.classList.add("spot");
  // La précision « cuisine partagée » est déjà sur le site : l'agent la remonte, il n'invente rien.
  garden.querySelector(".demo-note").innerHTML =
    "<b>Gluten-free crust.</b> Allergens: milk. Baked in a shared kitchen with wheat.";
  list.prepend(garden);

  const fold = el("div", "fold");
  fold.append(el("h3", "fold-title", "These three contain wheat"));
  for (const id of ["margherita", "pepperoni", "vegan"]) {
    const it = items[ids.indexOf(id)];
    it.classList.add("folded");
    fold.append(it);
  }
  list.append(fold);


  if (dir === "A") {
    const note = el("div", "chalk-note",
      `moved up for you<br><span>${why.replace("You opened", "you opened")}</span><u>undo</u>`);
    garden.append(note);
  }

  if (dir === "B") {
    const bar = el("div", "why-row",
      `<p><strong>This menu was rearranged for you.</strong> ${why}</p>
       <button class="t-pill ghost">Undo</button>`);
    // En mode ligne, une seule phrase courte qui tient sur une ligne
  if (qs.get("bar") === "ligne") bar.innerHTML = `<span class="m-mark"></span><span class="m-why"><strong>Moved up for you</strong> because you checked allergens and searched “gluten”.</span><span class="m-undo">Undo</span>`;
  list.before(bar);
    const ghost = el("div", "ghost-slot", "Garden Veggie was here");
    fold.insertBefore(ghost, fold.children[3]); // entre Pepperoni et Roasted Veg, sa place d'origine
  }

  if (dir === "C") {
    const dock = el("div", "dock",
      `<span class="mark">Tailor</span>
       <p><strong>Gluten-free first, wheat pizzas folded below.</strong> ${why}</p>
       <button class="t-pill line">Undo</button><button class="t-pill solid">Keep it</button>`);
    document.body.append(dock);
  }
}

// Directions 2 : un système de marque chacun (V = Vercel, L = Linear, P = Apple).
if (dir === "V") {
  const line = el("p", "v-note",
    `Moved up for you. ${why} <a>Undo</a>`);
  list.before(line);
}
if (dir === "L") {
  const bar = el("div", "l-bar",
    `<span class="l-mark"></span><strong>Rearranged for you</strong><span class="l-why">${why}</span>
     <span class="l-undo"><kbd>⌘Z</kbd> Undo</span>`);
  // En mode ligne, une seule phrase courte qui tient sur une ligne
  if (qs.get("bar") === "ligne") bar.innerHTML = `<span class="m-mark"></span><span class="m-why"><strong>Moved up for you</strong> because you checked allergens and searched “gluten”.</span><span class="m-undo">Undo</span>`;
  list.before(bar);
}
if (dir === "P") {
  const bar = el("div", "p-bar",
    `<p><strong>This menu was rearranged for you.</strong> ${why}</p>
     <button class="p-ghost">Undo</button><button class="p-solid">Keep</button>`);
  document.body.append(bar);
}

// M : le mélange. Barre de commande Linear, raison en Geist Mono (Vercel), Keep à la manière d'Apple.
if (dir === "M" || dir === "MA") {
  const bar = el("div", "m-bar",
    `<span class="m-mark"></span><strong>Rearranged for you</strong><span class="m-why">${why}</span>
     <span class="m-undo"><kbd>⌘Z</kbd> Undo</span><span class="m-keep">Keep</span>`);
  // En mode ligne, une seule phrase courte qui tient sur une ligne
  if (qs.get("bar") === "ligne") bar.innerHTML = `<span class="m-mark"></span><span class="m-why"><strong>Moved up for you</strong> because you checked allergens and searched “gluten”.</span><span class="m-undo">Undo</span>`;
  list.before(bar);
}

