import { makeContext, FlowAbort } from "../../swarm/tools/suite/flows/kit.mjs";
import { seedScript } from "../../swarm/tools/suite/login.mjs";
import { CLINIC, PASSWORD, SECOND_CLINIC, flatten, makeApi } from "../../swarm/tools/apps/aleef-clinic.flows/shared.mjs";
import { loadWords } from "./words.mjs";

export { CLINIC, SECOND_CLINIC, PASSWORD, flatten };

export const PETS = {
  mishmish: { id: "a1111111-1111-4111-8111-111111111111", code: "A1111111", name: "Mishmish", owner: "Dina Sample", ownerId: "o1" },
  rex: { id: "a2222222-2222-4222-8222-222222222222", code: "A2222222", name: "Rex", owner: "Karim Example", ownerId: "o2" },
  luna: { id: "a3333333-3333-4333-8333-333333333333", code: "A3333333", name: "Luna", owner: "Sara Placeholder", ownerId: "o3" },
};

export const EMAILS = {
  owner: "dummy.vet@example.invalid",
  vet: "sample.vet@example.invalid",
  tech: "tarek.technician@example.invalid",
  recep: "nour.receptionist@example.invalid",
};

const MARK_BY_NAME = `(name) => {
  document.querySelectorAll('[data-flow=named]').forEach((e) => e.removeAttribute('data-flow'));
  const clean = (text) => (text || '').replace(/\\s+/g, ' ').replace(/\\s*\\*$/, '').trim();
  const names = (e) => [e.getAttribute('aria-label'), ...(e.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.innerText), ...[...(e.labels || [])].map((l) => l.innerText), e.getAttribute('placeholder'), e.getAttribute('name'), e.id, e.tagName === 'BUTTON' ? e.innerText : ''].map(clean);
  const all = [...document.querySelectorAll('input, textarea, select, button, [role=combobox], [role=switch]')].filter((e) => e.getClientRects().length || e.type === 'file');
  const hit = all.find((e) => names(e).includes(name)) || all.find((e) => names(e).some((n) => n.startsWith(name)));
  hit?.setAttribute('data-flow', 'named');
  return !!hit;
}`;

export const DIALOG = "[role=dialog], [role=alertdialog]";

export const petPicturesAsked = (calls, oldBuild = process.env.CLINIC_BUILD_ASKS_PICTURES ?? "") => !oldBuild && calls.some((call) => call.name === "get_clinic_pet_pictures");

export function holdPressesForFilm(page, { ms = 15000, log = console.log } = {}) {
  const press = page.click;
  page.click = async (css) => {
    if (await page.eval("!!document.getElementById('boot')")) {
      log("       waited for the start film before a press");
      try { await page.waitFor("!document.getElementById('boot')", ms); } catch { throw new FlowAbort("the start film did not end, so nothing under it can be pressed"); }
    }
    const rest = await page.eval("(async () => { const e = document.querySelector(" + JSON.stringify(css) + "); if (!e) return null; e.scrollIntoView({ block: 'center' }); let last = '', same = 0, moved = 0; for (let n = 0; n < 120 && same < 2; n++) { await new Promise(requestAnimationFrame); const r = e.getBoundingClientRect(); const now = [r.x, r.y, r.width, r.height].join(); if (now === last) same++; else { same = 0; if (last) moved++; } last = now; } return { still: same >= 2, moved }; })()");
    if (rest && !rest.still) throw new FlowAbort(css + " did not stop moving, so it was not pressed");
    if (rest?.moved) log("       waited for " + css + " to stop moving");
    await page.eval("(() => { const meant = document.querySelector(" + JSON.stringify(css) + "); window.__press = 'no pointerdown'; addEventListener('pointerdown', (e) => { window.__press = meant?.contains(e.target) ? 'hit' : 'landed on ' + e.target.tagName + '.' + String(e.target.className).slice(0, 40); }, { capture: true, once: true }); })()");
    await press.call(page, css);
    const landed = await page.eval("window.__press");
    if (landed && landed !== "hit") log("       press on " + css + ": " + landed);
  };
}

export const openVisit = (c, pet) => c.api.rpc("start_clinic_visit", { p_pet_id: pet.id, p_owner_id: pet.ownerId, p_clinic_id: CLINIC });

export const planted = (id, list = process.env.CLINIC_PLANT ?? "") => list.split(",").map((part) => part.trim()).some((part) => part === id || part === "all");

export const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

export function clinicFlow({ id, title, lane, as = null, limitSec = 150, expectFail, plant, run }) {
  const definition = { id, title, lane, as, plant };
  return {
    id, title, lane, persona: null, tiers: ["T0", "T1", "flows"], limitSec, expectFail, definition,
    run: (official) => walk(official, { ...definition, run }),
  };
}

async function walk(official, definition) {
  const checks = [];
  const record = (id, ok, detail) => {
    if (checks.some((check) => check.id === id)) throw new FlowAbort("the check id '" + id + "' is used twice");
    checks.push({ id, ok, detail });
  };
  const { page, lang, origin, proxy, supabaseUrl } = official;
  holdPressesForFilm(page);
  const api = makeApi(proxy);
  await api.send("/__dev/reset", { body: {} });

  const c = makeContext({ official, supabaseUrl, root: "", locale: loadWords(lang), recordCheck: record, generic: async () => {}, applyMutation: async () => {} });
  Object.assign(c, {
    api, origin, w: (en, ar) => (lang === "ar" ? ar : en),
    state: async (table) => (await api.send("/rest/v1/" + table, { method: "GET" })).body,
    calls: async (name) => (await api.send("/__dev/calls", { method: "GET" })).body.filter((call) => call.name === name),
    clearFake: async () => { await api.send("/__dev/fault", { method: "DELETE" }); await api.send("/__dev/refuse", { method: "DELETE" }); },
    override: (match, body, status = 200) => api.refuseWith({ match, status, body, times: 1000 }),
    plant: async () => {
      if (!planted(definition.id)) return false;
      console.log("       [" + definition.id + " PLANTED: " + definition.plant.defect + "]");
      await definition.plant.run(c);
      return true;
    },
  });
  c.sleepUntil = async (test, ms = 10000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await test()) return true;
      if (Date.now() > end) return false;
      await c.sleep(250);
    }
  };
  c.signInAs = async (persona) => {
    await page.clearInit();
    await page.init(await startScript(api, lang));
    const session = await api.switchTo(persona);
    if (lang !== "en") await api.send("/rest/v1/profiles?id=eq." + session.user.id, { method: "PATCH", body: { language: lang } });
    await page.init("if (!sessionStorage.getItem('flow-seeded-" + persona + "')) { sessionStorage.setItem('flow-seeded-" + persona + "', '1'); " + seedScript(supabaseUrl, session) + " }");
  };
  c.signedOut = async (extra = "") => {
    await page.clearInit();
    await page.init(await startScript(api, lang));
    if (extra) await page.init(extra);
  };
  c.signInForm = async (email, password = PASSWORD) => {
    await c.open("/auth/signin?form");
    await c.type(c.t("signIn.identifier"), email);
    await c.type(c.t("signIn.password"), password);
    await c.tap(c.t("signIn.enter"));
    return c.sleepUntil(async () => (await c.path()).startsWith("/app/"), 15000);
  };
  c.count = (css, text) => page.eval("[...document.querySelectorAll(" + JSON.stringify(css) + ")].filter((e) => e.getClientRects().length && (" + JSON.stringify(text ?? "") + " === '' || (e.innerText || e.getAttribute('aria-label') || '').trim() === " + JSON.stringify(text ?? "") + ")).length");
  c.pressTwice = async (label) => page.eval("(() => { const b = [...document.querySelectorAll('button')].find((e) => e.getClientRects().length && !e.disabled && e.innerText.trim() === " + JSON.stringify(label) + "); if (!b) return false; b.click(); b.click(); return true; })()");
  c.enter = async () => {
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : "" });
  };

  c.named = async (name) => {
    const found = await c.sleepUntil(() => page.eval("(" + MARK_BY_NAME + ")(" + JSON.stringify(name) + ")"), 8000);
    if (!found) throw new FlowAbort("no control is named " + JSON.stringify(name));
    return "[data-flow=named]";
  };
  c.type = async (name, value) => page.type(await c.named(name), value);
  c.press = async (name) => page.click(await c.named(name));
  c.choose = async (name, option) => {
    const css = await c.named(name);
    const native = await page.eval("(() => { const box = document.querySelector('" + css + "'); if (box.tagName !== 'SELECT') return false; const wanted = " + JSON.stringify(option instanceof RegExp ? { re: option.source } : { text: option }) + "; const hit = [...box.options].find((o) => wanted.re ? new RegExp(wanted.re).test(o.label) : o.value === wanted.text || o.label === wanted.text); if (!hit) return 'none'; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(box, hit.value); box.dispatchEvent(new Event('change', { bubbles: true })); return 'set'; })()");
    if (native === "set") return;
    if (native === "none") throw new FlowAbort(name + " has no option " + option);
    await page.click(css);
    await c.tap(option, { within: "[role=listbox]" });
  };
  c.like = (key) => new RegExp(c.t(key).split(/\{\{[^}]+\}\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*"));
  c.has = (key) => c.hasText(c.like(key));
  c.says = (key, ms) => c.waitText(c.like(key), ms);
  const wording = (key) => (c.t(key).includes("{{") ? c.like(key) : c.t(key));
  c.act = async (key, opts) => c.tap(wording(key), opts);
  c.inDialog = async (key) => c.tap(wording(key), { within: DIALOG });
  c.firstRadio = () => page.eval("(() => { const radio = [...document.querySelectorAll('[role=radio], input[type=radio]')].find((e) => !e.disabled && e.getAttribute('aria-disabled') !== 'true'); radio?.click(); return !!radio; })()");
  c.lookUp = async (pet) => {
    await c.type(c.t("scanDesk.id_label"), pet.code);
    await page.eval("(() => { window.__probe = []; for (const kind of ['pointerdown', 'pointerup', 'click', 'submit']) addEventListener(kind, (e) => window.__probe.push(kind + ':' + e.target.tagName + '.' + String(e.target.className).slice(0, 30)), true); })()");
    await c.tap(c.t("scanDesk.id_find"));
    const found = await c.waitText(pet.name);
    if (!found) console.log("       probe " + await page.eval("JSON.stringify({ seen: window.__probe, value: document.querySelector('#scan-pet-id')?.value, wrong: !!document.querySelector('[aria-invalid=true]'), loading: !!document.querySelector('[aria-busy=true]') })"));
    c.need("s1-" + pet.name, found, "");
    await c.sleep(1000);
  };
  c.startVisit = async () => {
    if (!(await c.has("checkIn.start"))) return c.act("checkIn.go_on");
    await c.firstRadio();
    await c.act("checkIn.start");
    return c.sleep(1500);
  };
  c.signOut = async () => c.tap(c.t("frame.signOut"));
  c.shown = (name) => page.eval("(" + MARK_BY_NAME + ")(" + JSON.stringify(name) + ")");

  if (definition.as) await c.signInAs(definition.as);
  else await c.signedOut();

  try {
    await definition.run(c);
    const calls = (await c.api.send("/__dev/calls", { method: "GET" })).body;
    if (petPicturesAsked(calls)) c.check("s2", false, "");
  } catch (error) {
    record("ABORT", false, (error instanceof FlowAbort ? "" : (error?.name ?? "Error") + ": ") + String(error?.message ?? error).slice(0, 300));
  }
  const headings = await page.eval("[...document.querySelectorAll('h1')].filter((e) => e.getClientRects().length).length").catch(() => -1);
  record("one-h1", headings === 1, headings + " h1 on the last screen");
  const layout = await page.eval("({ over: document.documentElement.scrollWidth - window.innerWidth, length: document.body.innerText.trim().length })").catch((error) => ({ error: String(error) }));
  record("layout-fits", !layout.error && layout.over <= 1, "the page is wider than the window by " + layout.over + " px " + (layout.error ?? ""));
  record("layout-not-blank", !layout.error && layout.length > 0, "the page is blank " + (layout.error ?? ""));
  await c.clearFake();
  return checks;
}

export async function startScript(api, lang) {
  const { socket } = (await api.send("/__dev/push", { method: "GET" })).body;
  return "try { localStorage.setItem('i18nextLng', " + JSON.stringify(lang) + "); localStorage.setItem('permissions_asked', 'true'); } catch (e) {}\n"
    + "(() => { const Native = window.WebSocket; window.WebSocket = class extends Native { constructor(url, protocols) { const target = new URL(url, location.href); const local = target.pathname.startsWith('/realtime/') ? " + JSON.stringify(socket) + " + target.pathname + target.search : url; super(local, protocols); } }; })();";
}

export const fakeCameraScript = (delayMs = 0) => "(() => { window.__tracks = []; const media = navigator.mediaDevices; if (!media) return;"
  + " media.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake-back', label: 'back camera', groupId: 'fake' }];"
  + " media.getUserMedia = async (wanted) => { await new Promise((r) => setTimeout(r, " + delayMs + "));"
  + " let stream; if (wanted && wanted.audio && !wanted.video) { const audio = new AudioContext(); const out = audio.createMediaStreamDestination(); const tone = audio.createOscillator(); tone.connect(out); tone.start(); stream = out.stream; }"
  + " else { const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240; const paint = canvas.getContext('2d'); setInterval(() => { paint.fillStyle = '#333'; paint.fillRect(0, 0, 320, 240); }, 200); paint.fillRect(0, 0, 320, 240); stream = canvas.captureStream(5); }"
  + " window.__tracks.push(...stream.getTracks()); return stream; }; })();";

export async function bookFollowUp(c, { time = "17:00", days = 9, confirmed = true } = {}) {
  const made = await c.api.rpc("create_clinic_appointment", { p_patient_id: PETS.mishmish.id, p_appointment_date: inDays(days), p_appointment_time: time, p_service_type: "Checkup", p_is_follow_up: true, p_original_appointment_id: "ap4" });
  const id = made.data.id;
  if (confirmed) for (const table of ["_appts", "_followUps"]) await c.api.send("/rest/v1/" + table + "?id=eq." + id, { method: "PATCH", body: { status: "confirmed", owner_confirmation_status: "confirmed" } });
  return id;
}
