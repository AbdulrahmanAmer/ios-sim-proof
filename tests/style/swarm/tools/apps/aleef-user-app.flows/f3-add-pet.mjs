import { CATALOG, PET_PICTURE, makePng } from "./answers.mjs";

const word = (c, en, ar) => (c.lang === "ar" ? ar : en);
const named = (c, row) => (c.lang === "ar" ? row.name_ar : row.name_en);

const CUTS = process.env.SUITE_CUTOUT === "on", SERVICE = "https://aleef-pet-cutout.omaralaa-s-official.workers.dev";

export default {
  allowOrigins: CUTS ? [SERVICE] : [],
  id: "F3", title: "add pet with photo", persona: "karim", lane: "w4",
  mutations: { "stale-pets-read": { answers: [{ match: "/rest/v1/pets?", method: "GET", status: 200, body: [] }] } },
  async run(c) {
    const species = CATALOG.pet_species[0], breed = CATALOG.pet_breeds[0], color = CATALOG.pet_colors[0];
    if (CUTS) {
      if (!["inpage", "webdriver"].some((driver) => process.argv.includes(driver))) await c.page.reroute(SERVICE, c.overlay);
      await c.answer("/v1/pet-mask", { status: 200, base64: makePng(640, 480, [0, 0, 0]).toString("base64"), type: "image/png" });
    }
    await c.open("/owner/pets/new");
    c.need("wizard-opens", await c.waitText(c.t("add_new_pet")), "the add-pet wizard did not open: " + (await c.text()).slice(0, 120));

    const photoBytes = await c.uploadImage("input[type=file]:not([capture])", "biscuit.jpg");
    c.need("crop-opens", await c.waitText(c.t("crop_photo")), "the crop dialog did not open after picking a " + photoBytes + " byte JPEG; the screen says: " + (await c.text()).slice(0, 200));
    await c.tap(c.t("confirm"));
    c.need("crop-closes", await c.waitGone(c.t("crop_photo")), "the crop dialog stayed open after Confirm");
    await c.fill("pet-name", "Biscuit");
    await c.tap(named(c, species));
    await c.tap(word(c, "Continue", "التالي"));
    c.need("step-2", await c.waitFor("!!document.querySelector('[role=combobox]')"), "no breed select on step 2");
    await c.page.click("[role=combobox]");
    await c.tap(named(c, breed), { any: true });
    await c.tap(c.t("gender_female"));
    await c.tap(word(c, "Continue", "التالي"));
    c.need("step-3", await c.waitFor("!!document.querySelector('#pet-dob')"), "no date of birth on step 3");
    await c.tap(named(c, color));
    await c.setValue("#pet-dob", "2024-03-05");
    await c.tap(word(c, "Continue", "التالي"));
    await c.tap(word(c, "Register my pet", "سجل أليفي"));
    c.need("lands-pets", await c.waitPath("/owner/pets"), "after Register she is at " + (await c.path()));

    const photoCalls = await c.calls("/functions/v1/verify-owner-pet-photo", "POST");
    c.check("photo-verified", photoCalls.length === 1 && photoCalls[0].body.length > 1000, "verify-owner-pet-photo calls: " + photoCalls.length + ", body bytes " + photoCalls[0]?.body.length);
    const saved = await c.calls("/rest/v1/pets", "POST");
    const row = saved[0]?.json?.[0] ?? saved[0]?.json;
    const want = { name: "Biscuit", species: species.code, breed: breed.name_en, gender: "female", color: color.name_en, date_of_birth: "2024-03-05" };
    const wrong = Object.entries(want).filter(([k, v]) => row?.[k] !== v).map(([k, v]) => k + "=" + JSON.stringify(row?.[k]) + " wanted " + JSON.stringify(v));
    c.check("pet-saved", saved.length === 1 && wrong.length === 0 && row?.picture_url === PET_PICTURE(c.supabaseUrl), "pets POSTs " + saved.length + "; " + wrong.join("; ") + "; picture_url " + row?.picture_url);
    const cutoutCalls = (await c.calls("/rest/v1/pet_cutouts")).length + (await c.calls("cutout")).filter((x) => !x.url.includes("/rest/v1/")).length;
    if (CUTS) {
      const asked = async () => (await c.calls("/v1/pet-mask", "POST")).length;
      for (let i = 0; i < 40 && !(await asked()); i++) await c.sleep(500);
      await c.sleep(1500);
      c.check("cutout-asked", (await asked()) === 1, "the service was asked " + await asked() + " times");
    }
    else c.check("cutout-off", cutoutCalls === 0, "cut-out requests with the feature off: " + cutoutCalls);
    c.check("pet-listed", await c.waitText("Biscuit", 10000), "Biscuit is not on the pets list: " + (await c.text()).slice(0, 160));
  },
};
