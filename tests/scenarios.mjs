// The five scripted visitors on Little Oven Pizza, shared by tests/visitors.mjs (does Tailor do
// something acceptable?) and tests/measure.mjs (how much does it help, with and without Tailor?).
// Each visitor: what they do (act), what Tailor should do for them (check), and where the thing
// they need is on the page (target), for the reading distance, and which changes serve them (fits).

// Fixed day and hour for each visitor: Tuesday to Sunday the restaurant is open 12 pm to 9 pm.
export const at = (day, hm) => { const d = new Date(2026, 11, 7 + ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].indexOf(day)); const [h, m] = hm.split(":"); d.setHours(+h, +m); return d; };

export const page$ = {
  firstPizza: (p) => p.textContent("#menu-items .menu-item h3"),
  lit: (p, sel) => p.$eval(sel, (el) => el.classList.contains("tailor-highlight")).catch(() => false),
  visitFirst: (p) => p.evaluate(() => { let n = document.querySelector(".intro").nextElementSibling; while (n?.classList.contains("tailor-note")) n = n.nextElementSibling; return n?.id === "visit"; }),
  fulfillment: (p) => p.inputValue("#fulfillment"),
};
export const select = (p, sel, word) => p.evaluate(([sel, word]) => {
  const el = document.querySelector(sel), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const i = n.textContent.indexOf(word);
    if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); getSelection().removeAllRanges(); getSelection().addRange(r); return true; }
  }
  return false;
}, [sel, word]);

export const VISITORS = [
  {
    id: "gluten", fits: ["pizza_first/garden-veggie", "point_out/allergens"], target: "#menu-items .menu-item[data-pizza='garden'] h3", task: "Gluten and milk free", when: at("tuesday", "19:10"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      await p.hover("#menu-items .menu-item:nth-child(1) .demo-note"); await p.waitForTimeout(1800);
      await p.hover("#menu-items .menu-item:nth-child(3) .demo-note"); await p.waitForTimeout(1800);
      await select(p, "#menu", "gluten-free");
    },
    async check(p) {
      const garden = (await page$.firstPizza(p)) === "Garden Veggie", note = await page$.lit(p, "#menu > p:nth-of-type(2)");
      return { ok: garden || note, detail: `Garden Veggie first: ${garden}, allergen sentence highlighted: ${note}` };
    },
  },
  {
    id: "ten", fits: ["point_out/order_time"], target: "label[for='order-time']", task: "Ten pizzas for 6 pm", when: at("thursday", "15:20"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      for (let i = 0; i < 6; i++) { await p.click("#menu-items .menu-item:nth-child(2) button"); await p.waitForTimeout(150); }
      for (let i = 0; i < 4; i++) { await p.click("#menu-items .menu-item:nth-child(1) button"); await p.waitForTimeout(150); }
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const time = await page$.lit(p, "label[for='order-time']");
      return { ok: time, detail: `order time highlighted: ${time}` };
    },
  },
  {
    id: "monday", fits: ["point_out/opening_hours", "find_us_first/find_us"], target: "#opening-hours", task: "Monday hours", when: at("monday", "18:40"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded(); await p.waitForTimeout(2500);
      await p.click("#menu-items .menu-item:nth-child(1) button");
      await p.click("#menu-items .menu-item:nth-child(2) button");
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const hours = await page$.lit(p, "#opening-hours"), up = await page$.visitFirst(p);
      return { ok: hours || up, detail: `opening hours highlighted: ${hours}, Find us moved up: ${up}` };
    },
  },
  {
    id: "stay", fits: ["point_out/neighbors", "find_us_first/find_us"], target: "#around-note", task: "Stay nearby", when: at("saturday", "13:05"),
    async act(p) {
      await p.click("nav a[href='#visit']"); await p.waitForTimeout(4500);
      await select(p, "#visit", "Staying over");
    },
    async check(p) {
      const n = await page$.lit(p, "#around-note");
      return { ok: n, detail: `neighbors sentence highlighted: ${n}` };
    },
  },
  {
    id: "pickup", fits: ["point_out/pickup_or_delivery", "find_us_first/find_us", "point_out/opening_hours"], target: "label[for='fulfillment']", task: "Switch to pickup", when: at("wednesday", "19:30"),
    async act(p) {
      await p.locator("#menu").scrollIntoViewIfNeeded();
      await p.click("#menu-items .menu-item:nth-child(4) button");
      // Real keys, as a person would: the page sees a trusted change.
      await p.focus("#fulfillment"); await p.keyboard.type("D"); await p.keyboard.press("Tab");
      await p.click("#address"); await p.waitForTimeout(6000);
      await p.click("#cart-heading");
      await p.waitForTimeout(1000);
      await p.locator("#cart").scrollIntoViewIfNeeded();
    },
    async check(p) {
      const kept = (await page$.fulfillment(p)) === "delivery";
      const shown = (await page$.lit(p, "label[for='fulfillment']")) || (await page$.visitFirst(p)) || (await page$.lit(p, "#visit-note"));
      return { ok: kept && shown, detail: `visitor's delivery choice kept: ${kept}, pickup option or address shown: ${shown}` };
    },
  },
];

