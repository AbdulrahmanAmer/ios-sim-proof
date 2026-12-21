import seed from "../../../../../preview/seeds/live.mjs";
const P1 = "a1111111-1111-4111-8111-111111111111", C1 = "c1111111-1111-4111-8111-111111111111";
const UNKNOWN_PET = "a9999999-9999-4999-8999-999999999999";
const ABOVE = [
  ["/owner/pets/" + P1 + "/card", "/owner/pets/" + P1],
  ["/owner/pets/" + P1 + "/vaccinations", "/owner/pets/" + P1],
  ["/owner/pets/" + P1 + "/vaccinations/add", "/owner/pets/" + P1 + "/vaccinations"],
  ["/owner/pets/" + P1, "/owner/pets"],
  ["/owner/pets/new", "/owner/pets"],
  ["/owner/network/" + C1, "/owner/network"],
  ["/owner/profile/settings", "/owner/profile"],
];

export default {
  id: "F9", title: "back navigation", persona: "dina", lane: "w9",
  allowFailed: ["id=eq." + UNKNOWN_PET],
  mutations: { "unknown-pet-exists": { answers: [{ match: "/rest/v1/pets?select=*&id=eq." + UNKNOWN_PET, method: "GET", status: 200, body: { ...seed.tables.pets[0], id: UNKNOWN_PET, name: "Ghost" } }] } },
  async run(c) {
    const back = () => c.tap(c.t("back_button"), { nth: 0 });

    const wrong = [];
    for (const [route, above] of ABOVE) {
      await c.open(route);
      try { await back(); } catch (e) { wrong.push(route + ": " + e.message.slice(0, 80)); continue; }
      if (!(await c.waitPath(above, 6000))) wrong.push(route + " -> " + (await c.path()) + " (wanted " + above + ")");
    }
    c.check("back-goes-up", wrong.length === 0, wrong.join(" ; "));

    await c.open("/owner");
    await c.page.eval("document.querySelector('a[href$=\"/card\"]')?.click()");
    c.need("walk-card", await c.waitPath("/owner/pets/" + P1 + "/card"), "Home's Digital ID did not open the card: " + await c.path());
    await back();
    const home = await c.waitPath("/owner");
    const idx = await c.page.eval("history.state && history.state.idx");
    c.check("back-returns-where-she-came-from", home && idx === 0, "after back: " + await c.path() + ", history idx " + idx);

    await c.open("/owner/pets/" + UNKNOWN_PET + "/card");
    const said = await c.waitText(c.t("pet_not_found"), 10000);
    if (said) await c.tap(c.t("back_to_pets"));
    c.check("missing-pet-way-out", said && await c.waitPath("/owner/pets", 6000), "pet-not-found shown=" + said + ", then at " + await c.path());
  },
};
