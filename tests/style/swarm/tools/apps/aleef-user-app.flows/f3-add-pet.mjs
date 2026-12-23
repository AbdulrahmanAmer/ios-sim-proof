import { CATALOG, PET_PICTURE, makePng } from "./answers.mjs";

const word = (c, en, ar) => (c.lang === "ar" ? ar : en);
const named = (c, row) => (c.lang === "ar" ? row.name_ar : row.name_en);
const pick = (species, breed, color) => ({
  species: CATALOG.pet_species.find((s) => s.code === species),
  breed: CATALOG.pet_breeds.find((b) => b.species_code === species && b.name_en === breed),
  color: CATALOG.pet_colors.find((x) => x.species_code === species && x.name_en === color),
});
const CAT = { id: "", name: "Biscuit", gender: "female", born: "2024-03-05", ...pick("cat", "Persian", "Orange") };
const BIRD = { id: "bird-", name: "Kiwi", gender: "unknown", born: "2025-01-20", ...pick("bird", "Cockatiel", "Yellow") };

async function register(c, pet) {
  await c.open("/owner/pets/new");
  c.need(pet.id + "wizard-opens", await c.waitText(c.t("add_new_pet")), "the add-pet wizard did not open: " + (await c.text()).slice(0, 120));
  const photoBytes = await c.uploadImage("input[type=file]:not([capture])", pet.name.toLowerCase() + ".jpg");
  c.need(pet.id + "crop-opens", await c.waitText(c.t("crop_photo")), "the crop dialog did not open after picking a " + photoBytes + " byte JPEG; the screen says: " + (await c.text()).slice(0, 200));
  await c.tap(c.t("confirm"));
  c.need(pet.id + "crop-closes", await c.waitGone(c.t("crop_photo")), "the crop dialog stayed open after Confirm");
  await c.fill("pet-name", pet.name);
  await c.tap(named(c, pet.species));
  await c.tap(word(c, "Continue", "التالي"));
  c.need(pet.id + "step-2", await c.waitFor("!!document.querySelector('[role=combobox]')"), "no breed select on step 2");
  await c.page.click("[role=combobox]");
  await c.tap(named(c, pet.breed), { any: true });
  await c.tap(c.t("gender_" + pet.gender));
  await c.tap(word(c, "Continue", "التالي"));
  c.need(pet.id + "step-3", await c.waitFor("!!document.querySelector('#pet-dob')"), "no date of birth on step 3");
  await c.tap(named(c, pet.color));
  await c.setValue("#pet-dob", pet.born);
  await c.tap(word(c, "Continue", "التالي"));
  await c.tap(word(c, "Register my pet", "سجل أليفي"));
  c.need(pet.id + "lands-pets", await c.waitPath("/owner/pets"), "after Register she is at " + (await c.path()));
}

async function savedAs(c, pet, nth) {
  const photoCalls = await c.calls("/functions/v1/verify-owner-pet-photo", "POST");
  c.check(pet.id + "photo-verified", photoCalls.length === nth && photoCalls[nth - 1].body.length > 1000, "verify-owner-pet-photo calls: " + photoCalls.length + ", body bytes " + photoCalls[nth - 1]?.body.length);
  const saved = await c.calls("/rest/v1/pets", "POST");
  const row = saved[nth - 1]?.json?.[0] ?? saved[nth - 1]?.json;
  const want = { name: pet.name, species: pet.species.code, breed: pet.breed.name_en, gender: pet.gender, color: pet.color.name_en, date_of_birth: pet.born };
  const wrong = Object.entries(want).filter(([k, v]) => row?.[k] !== v).map(([k, v]) => k + "=" + JSON.stringify(row?.[k]) + " wanted " + JSON.stringify(v));
  c.check(pet.id + "pet-saved", saved.length === nth && wrong.length === 0 && row?.picture_url === PET_PICTURE(c.supabaseUrl), "pets POSTs " + saved.length + "; " + wrong.join("; ") + "; picture_url " + row?.picture_url);
}

const CUTS = process.env.SUITE_CUTOUT === "on", SERVICE = "https://aleef-pet-cutout.omaralaa-s-official.workers.dev";

export default {
  allowOrigins: CUTS ? [SERVICE] : [],
  id: "F3", title: "add a cat, then a bird, each with a photo", persona: "karim", lane: "w4",
  mutations: { "stale-pets-read": { answers: [{ match: "/rest/v1/pets?", method: "GET", status: 200, body: [] }] } },
  async run(c) {
    if (CUTS) {
      if (!["inpage", "webdriver"].some((driver) => process.argv.includes(driver))) await c.page.reroute(SERVICE, c.overlay);
      await c.answer("/v1/pet-mask", { status: 200, base64: makePng(640, 480, [0, 0, 0]).toString("base64"), type: "image/png" });
    }
    await register(c, CAT);
    await savedAs(c, CAT, 1);
    const cutoutCalls = (await c.calls("/rest/v1/pet_cutouts")).length + (await c.calls("cutout")).filter((x) => !x.url.includes("/rest/v1/")).length;
    if (CUTS) {
      const asked = async () => (await c.calls("/v1/pet-mask", "POST")).length;
      for (let i = 0; i < 40 && !(await asked()); i++) await c.sleep(500);
      await c.sleep(1500);
      c.check("cutout-asked", (await asked()) === 1, "the service was asked " + await asked() + " times");
    }
    else c.check("cutout-off", cutoutCalls === 0, "cut-out requests with the feature off: " + cutoutCalls);
    await register(c, BIRD);
    await savedAs(c, BIRD, 2);
    const listed = (await c.waitText(CAT.name, 10000)) && (await c.waitText(BIRD.name, 10000));
    c.check("pet-listed", listed, "Biscuit and Kiwi are not both on the pets list: " + (await c.text()).slice(0, 160));
  },
};
