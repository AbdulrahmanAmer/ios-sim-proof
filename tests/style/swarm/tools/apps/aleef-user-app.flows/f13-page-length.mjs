const PET = "a1111111-1111-4111-8111-111111111111", CLINIC = "c1111111-1111-4111-8111-111111111111";
export const PAGES = ["/owner", "/owner/pets", "/owner/pets/new", "/owner/pets/" + PET, "/owner/pets/" + PET + "/edit", "/owner/pets/" + PET + "/card", "/owner/pets/" + PET + "/vaccinations", "/owner/pets/" + PET + "/vaccinations/add",
  "/owner/network", "/owner/network/" + CLINIC, "/owner/membership", "/owner/profile", "/owner/profile/edit", "/owner/profile/referrals", "/owner/profile/notifications", "/owner/profile/settings", "/owner/profile/privacy", "/owner/profile/get-help", "/owner/profile/legal", "/owner/appointments", "/owner/services"];
export const LENGTH = "(() => { const ground = getComputedStyle(document.body).backgroundColor, long = document.documentElement.scrollHeight, held = new Map();" +
  "const fixed = (e) => { if (!e || e === document.documentElement) return false; if (!held.has(e)) held.set(e, getComputedStyle(e).position === 'fixed' || fixed(e.parentElement)); return held.get(e); };" +
  "let end = 0; const low = (r) => { if (r.width > 1 && r.height > 1) end = Math.max(end, r.bottom + scrollY); };" +
  "for (const e of document.querySelectorAll('#root *')) { if (fixed(e)) continue; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'contents') continue;" +
  "const drawn = /^(IMG|svg|BUTTON|INPUT|TEXTAREA|SELECT|CANVAS|VIDEO)$/.test(e.tagName) || s.backgroundImage !== 'none' || s.boxShadow !== 'none' || (!/, 0\\)$|transparent/.test(s.backgroundColor) && s.backgroundColor !== ground); if (drawn) low(e.getBoundingClientRect());" +
  "for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) { const g = document.createRange(); g.selectNodeContents(n); low(g.getBoundingClientRect()); } }" +
  "return { long, screen: innerHeight, end: Math.round(end), scrolls: long - innerHeight, under: Math.round(long - end) }; })()";
const BAR = 96, FOOT = 32;
export const emptyScroll = (m, width) => (m.scrolls <= 0 ? 0 : Math.max(0, Math.min(m.scrolls, m.under - FOOT - (width < 1024 ? BAR : 0))));

export default {
  id: "F13", title: "no page scrolls into nothing", persona: "dina", lane: "w4", limitSec: 240,
  mutations: { "pets-gone": { answers: [{ match: "/rest/v1/pets?", method: "GET", status: 200, body: [] }] } },
  async run(c) {
    const empty = [];
    let pets = "";
    for (const page of PAGES) {
      await c.open(page);
      const m = await c.page.eval(LENGTH);
      const px = emptyScroll(m, c.width);
      if (px > 0) empty.push(page + " " + px + " px (page " + m.long + ", content ends " + m.end + ")");
      if (page === "/owner/pets") pets = await c.text();
    }
    c.check("no-empty-scroll", empty.length === 0, empty.length + " of " + PAGES.length + " pages: " + empty.join("; "));
    c.check("pages-had-content", pets.includes("Mishmish"), "her pets were not on the pets page: " + pets.slice(0, 120));
  },
};
