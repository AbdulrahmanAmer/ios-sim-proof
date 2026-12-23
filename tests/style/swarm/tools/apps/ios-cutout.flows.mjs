import fs from "node:fs";
import path from "node:path";
import { wrapFlow } from "../suite/flows/wrap.mjs";
import { MASK_PATH, PHOTO_PATH } from "./ios-cutout.answers.mjs";

const REX = "a2222222-2222-4222-8222-222222222222";
const EDIT = "/owner/pets/" + REX + "/edit";
const SHOWN_ON = [["pets-list", "/owner/pets"], ["id-card", "/owner/pets/" + REX + "/card"], ["profile", "/owner/pets/" + REX], ["home", "/owner"]];
const FIRST_LOOK_MS = 6000;
const SLOW_MS = 10000;

const PICTURES = `[...document.querySelectorAll(".ds-petcut__img, .ds-petcut__photo, .lz-pet-c__cut")].map((image) => {
  const box = image.getBoundingClientRect();
  if (!image.complete || !image.naturalWidth || box.width < 1) return { kind: "not drawn" };
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d"); g.drawImage(image, 0, 0, 64, 64);
  const alpha = (x, y) => g.getImageData(x, y, 1, 1).data[3];
  const clear = [[1, 1], [62, 1]].every(([x, y]) => alpha(x, y) < 16), solid = alpha(32, 40) > 239;
  return { kind: clear && solid ? "cut" : solid ? "photo" : "empty", width: Math.round(box.width), height: Math.round(box.height), natural: image.naturalWidth + "x" + image.naturalHeight };
})`;
const SHOWS = (kind) => PICTURES + '.some((p) => p.kind === "' + kind + '")';
const SHOWN_NOW = "JSON.stringify(" + PICTURES + ")";

const outDir = () => path.resolve(process.argv[process.argv.indexOf("--out") + 1]);

async function picture(c, name) {
  const file = path.join(outDir(), "screens", name + "-" + c.lang + ".png");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await c.sleep(900);
  await c.page.screenshot(file);
}

async function pick(c) {
  const picked = await c.page.eval(`(async () => {
    const input = document.querySelector("input[type=file]:not([capture])");
    if (!input) return "no file field";
    const blob = await (await fetch(${JSON.stringify(c.supabaseUrl + PHOTO_PATH)})).blob();
    const files = new DataTransfer();
    files.items.add(new File([blob], "rex.jpg", { type: "image/jpeg" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return blob.size;
  })()`);
  c.need("crop-opens", await c.waitText(c.t("crop_photo")), "picked " + picked + "; the screen says: " + (await c.text()).slice(0, 200));
}

async function openEdit(c) {
  await c.open(EDIT);
  c.need("asks-for-a-photo", await c.waitText(c.t("pet_photo_complete_title")), (await c.text()).slice(0, 200));
}

async function acceptPhoto(c) {
  await openEdit(c);
  await pick(c);
  await c.tap(c.t("confirm"));
  c.need("photo-saved", await c.waitText(c.t("pet_photo_saved"), 25000), (await c.text()).slice(0, 200));
}

const stored = async (c, kind) => (await c.calls("/storage/v1/object/pet-images/", "POST")).filter((x) => x.url.includes("/" + kind + "/"));
const records = async (c) => (await c.calls("/rest/v1/pet_cutouts", "POST")).map((x) => x.json);

const made = {
  id: "CUT", title: "pick, crop and accept a photo; the cut-out on every screen that shows the pet", persona: "dina", lane: "cutout", limitSec: 240,
  mutations: { "mask-refused": { faults: [{ match: MASK_PATH, status: 502, times: 50 }] } },
  async run(c) {
    await openEdit(c);
    await pick(c);
    await picture(c, "cutout-1-crop");
    await c.tap(c.t("confirm"));
    c.need("photo-saved", await c.waitText(c.t("pet_photo_saved"), 25000), (await c.text()).slice(0, 200));
    c.check("crop-closes", await c.waitGone(c.t("crop_photo")));
    c.need("cut-on-edit", await c.waitFor(SHOWS("cut"), 30000), "shown: " + await c.page.eval(SHOWN_NOW) + "; records " + JSON.stringify(await records(c)).slice(0, 400));
    await picture(c, "cutout-2-edit");

    const asked = await c.calls(MASK_PATH, "POST"), originals = await stored(c, "originals"), cuts = await stored(c, "cutouts"), saved = await records(c);
    c.check("asked-once", asked.length === 1 && asked[0].json?.petId === REX, "mask requests: " + asked.length);
    c.check("whole-photo-kept", originals.length === 1 && originals[0].url.endsWith(asked[0]?.json?.original), "originals stored: " + originals.map((x) => x.url).join(", "));
    c.check("cut-stored", cuts.length === 1 && /-[0-9a-f]{16}(-\d+)?\.(png|webp)$/.test(cuts[0].url), "cuts stored: " + cuts.map((x) => x.url).join(", "));
    c.check("record-saved", saved.length === 1 && saved[0].meta.status === "cut", JSON.stringify(saved).slice(0, 300));

    for (const [n, [name, route]] of SHOWN_ON.entries()) {
      await c.open(route);
      c.check("cut-on-" + name, await c.waitFor(SHOWS("cut"), 20000), "shown: " + await c.page.eval(SHOWN_NOW));
      await picture(c, "cutout-" + (n + 3) + "-" + name);
    }
    c.check("never-asked-again", (await c.calls(MASK_PATH, "POST")).length === 1, "mask requests after five screens: " + (await c.calls(MASK_PATH, "POST")).length);
  },
};

const cancelled = {
  id: "CUT-CANCEL", title: "Cancel in the crop keeps the pet without a photo, and the same photo can be picked again", persona: "dina", lane: "cutout",
  async run(c) {
    await openEdit(c);
    await pick(c);
    await c.tap(c.t("cancel"));
    c.need("crop-closes", await c.waitGone(c.t("crop_photo")), "the crop dialog stayed open after Cancel");
    const sent = (await c.calls("/functions/v1/verify-owner-pet-photo", "POST")).length + (await c.calls(MASK_PATH, "POST")).length + (await stored(c, "originals")).length;
    c.check("nothing-sent", sent === 0, "requests after Cancel: " + sent);
    c.check("still-asks", await c.hasText(c.t("pet_photo_complete_title")));
    const again = await c.page.eval("document.querySelector('input[type=file]:not([capture])').value");
    c.check("same-photo-can-be-picked", again === "", "the file field still holds " + again);
  },
};

const refused = {
  id: "CUT-ERROR", title: "the cut-out service fails: the photo is shown, and the cut comes at the next start", persona: "dina", lane: "cutout", limitSec: 200,
  allowFailed: [MASK_PATH],
  async run(c) {
    await c.fault({ match: MASK_PATH, status: 502, times: 50 });
    await acceptPhoto(c);
    c.need("photo-instead", await c.waitFor(SHOWS("photo"), 20000), "shown: " + await c.page.eval(SHOWN_NOW));
    c.check("no-half-cut", (await stored(c, "cutouts")).length === 0 && (await records(c)).length === 0, "a cut or a record was stored");
    await picture(c, "cutout-error-edit");
    await c.clearFaults();
    await c.open("/owner/pets");
    c.check("cut-at-next-start", await c.waitFor(SHOWS("cut"), 30000), "shown: " + await c.page.eval(SHOWN_NOW));
  },
};

const slow = {
  id: "CUT-SLOW", title: "a slow cut-out service: the photo after six seconds, no swap under her eyes, the cut on the next screen", persona: "dina", lane: "cutout", limitSec: 200,
  async run(c) {
    await c.fault({ match: MASK_PATH, delayMs: SLOW_MS, times: 1 });
    await acceptPhoto(c);
    c.need("photo-while-waiting", await c.waitFor(SHOWS("photo"), FIRST_LOOK_MS + 3000), "shown: " + await c.page.eval(SHOWN_NOW));
    c.check("cut-not-ready-yet", (await records(c)).length === 0, "the cut was saved before the photo appeared: the delay did not work");
    await picture(c, "cutout-slow-edit");
    const until = Date.now() + SLOW_MS + 15000;
    while ((await records(c)).length === 0 && Date.now() < until) await c.sleep(500);
    c.need("cut-finishes", (await records(c)).length === 1, "no record after the slow answer");
    await c.sleep(1500);
    c.check("no-swap", await c.page.eval(SHOWS("photo") + " && !" + SHOWS("cut")), "shown: " + await c.page.eval(SHOWN_NOW));
    await c.open("/owner/pets");
    c.check("cut-on-next-screen", await c.waitFor(SHOWS("cut"), 20000), "shown: " + await c.page.eval(SHOWN_NOW));
  },
};

export const flows = [made, cancelled, refused, slow].map((def) => ({ ...wrapFlow(def, { appDir: "aleef-user-app" }), tiers: ["cutout"] }));
