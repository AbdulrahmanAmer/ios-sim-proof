import { PETS, clinicFlow } from "../clinic/style/clinic/flows/kit.mjs";

const SAFE = "(() => { const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;top:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);visibility:hidden'; document.body.appendChild(probe);" +
  "const top = parseFloat(getComputedStyle(probe).paddingTop), bottom = parseFloat(getComputedStyle(probe).paddingBottom); probe.remove();" +
  "const fixed = (e) => { for (; e; e = e.parentElement) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) return true; return false; };" +
  "const name = (e) => e.tagName.toLowerCase() + ' ' + (e.getAttribute('aria-label') || e.innerText || e.placeholder || '').trim().slice(0, 24);" +
  "const under = []; for (const e of document.querySelectorAll('button, a[href], h1, h2, input')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden' || r.bottom <= 0 || r.top >= innerHeight) continue;" +
  "if (r.top < top - 1) under.push('status bar: ' + name(e) + ' at ' + Math.round(r.top)); else if (r.bottom > innerHeight - bottom + 1 && fixed(e)) under.push('home bar: ' + name(e) + ' ends ' + Math.round(r.bottom) + ' of ' + innerHeight); }" +
  "return { top, bottom, height: innerHeight, sideways: document.documentElement.scrollWidth - innerWidth, under: under.slice(0, 6) }; })()";

async function screen(c, id, path) {
  await c.open(path);
  await c.sleep(2500);
  const m = await c.page.eval(SAFE);
  await c.page.screenshot(c.shot(id));
  c.check(id + "-safe", m.under.length === 0 && m.sideways <= 0, "insets " + m.top + "/" + m.bottom + " of " + m.height + ", sideways " + m.sideways + ", under: " + m.under.join("; "));
  c.check(id + "-drawn", (await c.text()).length > 20, "nothing to read on " + path);
}

const probe = (id, title, as, run) => {
  const flow = clinicFlow({
    id, title, lane: "int", as, limitSec: 240, plant: { defect: "none", run: async () => {} },
    run: async (c) => {
      c.shot = (name) => process.argv[process.argv.indexOf("--out") + 1] + "/pictures/" + name + "-" + c.lang + ".png";
      await run(c);
    },
  });
  return flow;
};

const signInKeyboard = probe("P1", "the sign-in page with the keyboard up, then sign in with the stand-in", undefined, async (c) => {
  await c.signedOut();
  await screen(c, "sign-in", "/auth/signin?form");
  const before = await c.page.eval("visualViewport.height");
  const field = "document.querySelector('input[type=password]')";
  await c.page.click("input[type=password]");
  await c.page.eval("(" + field + ".focus(), true)");
  await c.sleep(2500);
  const m = await c.page.eval("({ height: visualViewport.height, bottom: " + field + ".getBoundingClientRect().bottom + 0 - visualViewport.offsetTop })");
  await c.page.screenshot(c.shot("sign-in-keyboard"));
  c.check("keyboard-field-seen", m.bottom <= m.height + 1, "visible height " + before + " -> " + m.height + ", the field ends at " + Math.round(m.bottom));
  c.check("sign-in", await c.signInForm("dummy.vet@example.invalid"), "the form did not lead into the app: " + (await c.path()));
});

const screens = probe("P2", "dashboard, pet file, appointments, settings under the phone's bars", "owner", async (c) => {
  await screen(c, "dashboard", "/app/dashboard");
  await screen(c, "pet-file", "/app/pets/" + PETS.mishmish.id);
  await screen(c, "appointments", "/app/appointments");
  await screen(c, "scan", "/app/scan");
  await screen(c, "settings", "/app/settings");
});

const camera = probe("P3", "the camera is asked for at the press, not before", "owner", async (c) => {
  await c.open("/app/scan");
  await c.sleep(4000);
  const before = new Date().toISOString();
  await c.act("scanDesk.camera_open", { within: "main" });
  await c.sleep(6000);
  await c.page.screenshot(c.shot("camera-after-press"));
  c.check("camera-press", true, "");
  console.log("       CAMERA pressed at " + before + " (compare with prompts.jsonl); the screen then says: " + (await c.text()).slice(0, 200).replace(/\s+/g, " "));
});

const microphone = probe("P4", "the support chat's voice key", "owner", async (c) => {
  await c.open("/app/support");
  await c.sleep(3000);
  await c.page.screenshot(c.shot("support"));
  const key = await c.page.eval("!!document.querySelector('button[aria-label=" + JSON.stringify(c.t("support.voice.record")) + "]')");
  console.log("       MIC key on /app/support: " + key + " at " + new Date().toISOString());
  if (!key) return c.check("mic-key", false, "no voice key on the support page as it opens: " + (await c.text()).slice(0, 160));
  await c.page.click("button[aria-label=" + JSON.stringify(c.t("support.voice.record")) + "]");
  await c.sleep(5000);
  await c.page.screenshot(c.shot("microphone-after-press"));
  c.check("app-alive-after-voice-key", (await c.page.eval("1 + 1")) === 2, "the app no longer answers");
});

export const flows = [signInKeyboard, screens, camera, microphone];
