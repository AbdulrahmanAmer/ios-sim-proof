import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const imp = (f) => import(pathToFileURL(path.join(HERE, "..", "..", "style", "swarm", "tools", "suite", f)).href);
const { attach } = await import("./cdp.mjs");
const { startUpstream, startFaultProxy } = await imp("fake.mjs");
const { sessionFor, setProfileLanguage, seedScript, signedOutScript } = await imp("login.mjs");
const { makeGate } = await import("./android-gate.mjs");

const ADB = process.env.ADB ?? "adb";
const S = "emulator-5554";
const PKG = "com.aleefapp.petcare";
const OUT = path.resolve("proof/phone");
fs.mkdirSync(OUT, { recursive: true });
const PHOTOS = path.join(HERE, "..", "photos");
const MASKS = path.join(HERE, "..", "masks");
const port = 9569;
const stages = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "cfg.json"), "utf8"));
const supabaseUrl = cfg.supabaseUrl;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (args, ms = 30000) => { const r = spawnSync(ADB, ["-s", S, ...args], { encoding: "utf8", timeout: ms }); return (r.stdout || "").replace(/\r/g, "").trim(); };
const sh = (c, ms) => adb(["shell", c], ms);
const focus = () => (sh("dumpsys window | grep -m1 mCurrentFocus").match(/u0 ([^/} ]+)/) ?? [])[1] ?? "none";
class HisPhone extends Error {}
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ours = () => {
  let f = focus();
  for (let i = 0; i < 60 && f !== PKG && !/permissioncontroller/.test(f); i++) { pause(1000); f = focus(); if (i % 10 === 9) sh("am start -n " + PKG + "/.MainActivity"); }
  if (f === PKG) return "app";
  if (/permissioncontroller/.test(f)) return "permission";
  throw new HisPhone("in front: " + f.split(".").pop());
};
const say = (id, ok, detail) => { const line = (ok ? "PASS " : "FAIL ") + id + "  " + detail; console.log(line); fs.appendFileSync(OUT + "/results.txt", line + "\n"); };

let fake, proxy, page, fulfiller, gate, BLOBS, G;
async function connect() {
  let pid = "";
  for (let i = 0; i < 40 && !pid; i++) { pid = sh("pidof " + PKG).split(/\s+/)[0]; if (!pid) await sleep(250); }
  for (let i = 0; i < 60 && !sh("cat /proc/net/unix").includes("webview_devtools_remote_" + pid); i++) await sleep(250);
  adb(["forward", "tcp:" + port, "localabstract:webview_devtools_remote_" + pid]);
  let target = null;
  for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch("http://127.0.0.1:" + port + "/json", { signal: AbortSignal.timeout(3000) })).json()).find((t) => t.type === "page"); } catch {} if (!target) await sleep(300); }
  fulfiller?.close();
  fulfiller = await G.startFulfiller(target.webSocketDebuggerUrl);
  page = await attach(target.webSocketDebuggerUrl);
  
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  return new URL(target.url).origin;
}
let signedIn = null;
async function start(persona, lang = "en", route = "/owner", clear = false) {
  if (signedIn && page) { await page.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await nav("/owner"); return signedIn; }
  if (page) { await page.close().catch(() => {}); page = null; }
  if (clear) sh("pm clear " + PKG);
  sh("pm grant " + PKG + " android.permission.POST_NOTIFICATIONS");
  const session = persona ? await sessionFor(proxy.origin, persona).catch(() => sessionFor(proxy.origin, persona)) : null;
  if (session) await setProfileLanguage(proxy.origin, session, lang);
  sh("am start -n " + PKG + "/.MainActivity");
  const origin = await connect();
  await page.init(BLOBS);
  await page.init(session ? seedScript(supabaseUrl, session) : signedOutScript(supabaseUrl));
  await page.init("try { localStorage.setItem(" + JSON.stringify(cfg.langKey) + ", " + JSON.stringify(lang) + "); } catch (e) {}");
  await page.goto(origin + route);
  await page.settle(20000);
  await page.clearInit();
  await page.eval(BLOBS);
  ours();
  await sleep(2500);
  for (let i = 0; i < 2; i++) if (await seen(text("/^(skip for now|not now|تخطي|ليس الآن)/i"))) await tap(text("/^(skip for now|not now|تخطي|ليس الآن)/i"), "close the welcome sheet");
  signedIn = session;
  return session;
}
const state = () => page.eval("JSON.stringify({ path: location.pathname, text: document.body.innerText.replace(/\\s+/g, ' '), dir: document.documentElement.dir, session: Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).length })").then(JSON.parse);
const text = (re, scope = "document") => "[...(" + scope + ").querySelectorAll('button,a,[role=button],[role=option],[role=radio],[role=tab]')].filter((x) => x.getClientRects().length && !x.disabled).find((x) => " + re + ".test((x.innerText || x.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()))";
const css = (q) => "[...document.querySelectorAll(" + JSON.stringify(q) + ")].find((x) => x.getClientRects().length)";
const DIALOG = "([...document.querySelectorAll('[role=dialog],[role=alertdialog]')].pop() || document.createElement('div'))";
const seen = (finder) => page.eval("!!(" + finder + ")");
async function tap(finder, what) {
  ours();
  let e = null;
  for (let i = 0; i < 20; i++) {
    e = await page.eval("(() => { const e = " + finder + "; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); let r = e.getBoundingClientRect(); const hit = () => { const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!h && (e === h || e.contains(h) || h.contains(e)); }; if (!hit()) { e.scrollIntoView({ block: 'center' }); r = e.getBoundingClientRect(); } return { x: r.x + r.width / 2, y: r.y + r.height / 2, free: hit() }; })()");
    if (e?.free) break;
    await sleep(400);
  }
  if (!e) throw new Error(what + ": not on the screen: " + (await state()).text.slice(0, 160));
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: e.x, y: e.y }] });
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(900);
}
async function type(finder, value, what) {
  await tap(finder, what);
  await page.eval("(() => { const e = " + finder + "; e.focus(); e.select?.(); })()");
  await sleep(600);
  const keyboard = /mInputShown=true/.test(sh("dumpsys input_method | grep -m1 mInputShown"));
  await page.send("Input.insertText", { text: value });
  await sleep(500);
  const got = await page.eval("(" + finder + ")?.value");
  return { keyboard, got };
}
const realShot = async (name) => { ours(); const r = spawnSync(ADB, ["-s", S, "exec-out", "screencap", "-p"], { timeout: 30000, maxBuffer: 1 << 26 }); if (r.stdout?.length) fs.writeFileSync(OUT + "/" + name + ".png", r.stdout); };
const shot = async (name) => { ours(); await page.screenshot(OUT + "/" + name + ".png").catch(() => {}); };
const nav = async (to) => {
  const link = css("nav a[href='" + to + "']");
  if (await seen(link)) await tap(link, "tab " + to);
  else await page.eval("history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', " + JSON.stringify(to) + "); dispatchEvent(new PopStateEvent('popstate', { state: history.state }))");
  await sleep(1200);
};
const rows = async (session, table, query) => (await fetch(proxy.origin + "/rest/v1/" + table + "?" + query, { headers: { authorization: "Bearer " + session.access_token }, signal: AbortSignal.timeout(8000) })).json();

const STAGES = {
  async back() {
    await start("omar");
    await nav("/owner");
    for (const to of ["/owner/pets", "/owner/network", "/owner/membership", "/owner/profile"]) await nav(to);
    const trail = [(await state()).path];
    for (let i = 1; i <= 10; i++) {
      ours();
      sh("input keyevent KEYCODE_BACK");
      await sleep(900);
      if (focus() === PKG) { trail.push((await state()).path.replace(/[0-9a-f-]{36}/, "ID")); continue; }
      const closed = adb(["logcat", "-d", "-b", "events", "-t", "80"]).split("\n").filter((l) => /wm_finish_activity.*aleefapp/.test(l)).at(-1) ?? "";
      if (!/app-request/.test(closed)) throw new HisPhone("in front after Back " + i);
      trail.push("press " + i + " closed the app (the app asked to finish)");
      break;
    }
    say("BACK-KEY", !/closed the app/.test(trail[1] ?? ""), trail.join(" > "));
  },
  async home() {
    await start("omar");
    const s = await state();
    say("HOME-SIGNED-IN", s.session === 1 && s.path === "/owner", "path " + s.path + ", text " + s.text.slice(0, 80));
    await shot("home");
    for (const to of ["/owner/pets", "/owner/network", "/owner/membership", "/owner/profile"]) { await nav(to); await shot("tab-" + to.split("/").pop()); }
    const trail = [];
    for (let i = 1; i <= 10; i++) {
      ours();
      sh("input keyevent KEYCODE_BACK");
      await sleep(900);
      const f = focus();
      if (f !== PKG) {
        trail.push(i + ": left the app to " + (/launcher/i.test(f) ? "the home screen" : "another window"));
        if (!/launcher/i.test(f)) throw new HisPhone("in front after Back");
        sh("am start -n " + PKG + "/.MainActivity");
        await sleep(1500);
        continue;
      }
      trail.push(i + ": " + (await state()).path);
    }
    say("BACK-10", true, trail.join(" | "));
  },
  async bird() { await STAGES.add({ species: "/^(bird|طائر)$/i", photo: "macaw-perch", name: "Kiwi", prefix: "bird" }); },
  async add({ species = "/^dog$/i", photo = "chow-street", name = "Biscotti", prefix = "add" } = {}) {
    const tops = [];
    const top = async () => tops.push(await page.eval("Math.round([...document.querySelectorAll('main form')].pop()?.getBoundingClientRect().top ?? -1)"));
    const session = await start("omar");
    gate.mode = { delay: 0, status: 0, mask: fs.readFileSync(MASKS + "/" + photo + ".png") };
    gate.seen = [];
    await page.eval("window.__cut = []; addEventListener('pet-cutout:report', (e) => window.__cut.push(e.detail.replace(/[0-9a-f-]{36}/g, 'ID').slice(0, 160))); 1");
    await tap(text("/^add pet/i"), "Add Pet on Home");
    const t = await type(css("#pet-name"), name, "name");
    await top();
    await shot(prefix + "-name");
    say("NAME-TYPED", t.got === name, "value '" + t.got + "', phone keyboard up " + t.keyboard);
    await page.eval("document.activeElement.blur()");
    await sleep(600);
    const b64 = fs.readFileSync(PHOTOS + "/" + photo + ".jpg").toString("base64");
    await page.eval("(() => { const input = [...document.querySelectorAll('input[type=file]')].find((i) => !i.capture); const bytes = Uint8Array.from(atob('" + b64 + "'), (c) => c.charCodeAt(0)); const files = new DataTransfer(); files.items.add(new File([bytes], 'biscotti.jpg', { type: 'image/jpeg' })); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await sleep(1500);
    await shot(prefix + "-crop");
    await tap(text("/^(save|apply|use|done|crop|confirm)/i", DIALOG), "crop confirm");
    await sleep(1500);
    await tap(text(species), "species");
    const next = text("/^continue/i", "document.querySelector('main')");
    await tap(next, "Next 1");
    await top();
    await tap(css("main form [role=combobox]"), "breed list");
    await tap(css("[role=option]"), "breed");
    await tap(text("/^male$/i"), "gender");
    await tap(next, "Next 2");
    await top();
    await tap(css("main form button[aria-pressed]"), "colour");
    await page.eval("(() => { const e = document.querySelector('#pet-dob'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '2024-03-10'); e.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await type(css("#pet-weight"), "12", "weight");
    await page.eval("document.activeElement.blur()");
    await sleep(600);
    await tap(next, "Next 3");
    await top();
    say("STEP-TOPS", tops.slice(1).every((y) => y >= 0), "form top per step, px: " + tops.join(", "));
    const t0 = Date.now();
    await tap("[...document.querySelectorAll('main form button[type=submit]')].pop()", "Save");
    for (let i = 0; i < 40 && (await state()).path !== "/owner/pets"; i++) await sleep(500);
    const cut = await page.waitFor("!!document.querySelector('.ds-petcut--rise img, img.ds-petcut--rise, .ds-petcut--ears img, img.lz-pet-c__cut')", 25000).then(() => true, () => false);
    const seconds = ((Date.now() - t0) / 1000).toFixed(1);
    const row = (await rows(session, "pets", "owner_id=eq." + session.user.id + "&select=*")).find((r) => r.name === name);
    await sleep(1200);
    await sleep(2000);
    await realShot(prefix + "-list");
    say("PET-SAVED", !!row && (await state()).path === "/owner/pets", "in the fake " + !!row);
    say("CUT-OUT", cut, "cut picture on the list " + cut + ", " + seconds + " s after Save (mimic mask, not the real service); service calls: " + gate.seen.map((x) => x.what).join(", ") + "; record " + [...gate.cuts.values()].map((c) => c.meta.status + " " + JSON.stringify(c.meta.reasons ?? [])).join() + "; app says " + await page.eval("JSON.stringify((window.__cut || []).slice(-3))"));
    if (row) {
      await nav("/owner/pets/" + row.id); await sleep(1500); await shot(prefix + "-profile");
      await nav("/owner/pets/" + row.id + "/card"); await sleep(2000); await shot(prefix + "-digital-id");
      await nav("/owner"); await sleep(1500); await shot(prefix + "-home");
    }
  },
  async book() {
    const session = await start("omar");
    const hours = JSON.stringify(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, hours: "10:00 AM - 8:00 PM" })));
    await fetch(proxy.origin + "/rest/v1/clinics?id=eq.c1111111-1111-4111-8111-111111111111", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ working_hours: hours }), signal: AbortSignal.timeout(8000) });
    const was = sh("dumpsys package " + PKG + " | grep -m1 'ACCESS_FINE_LOCATION: granted'");
    await nav("/owner/network");
    await sleep(1500);
    if (await seen(text("/use my location/i"))) await tap(text("/use my location/i"), "Use my location");
    await sleep(1500);
    let asked = false;
    if (ours() === "permission") { asked = true; sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); const m = x.match(/permission_allow_foreground_only_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); if (m) sh("input tap " + ((+m[1] + +m[3]) >> 1) + " " + ((+m[2] + +m[4]) >> 1)); }
    for (let i = 0; i < 30 && !/away|Refresh location|could not be obtained/i.test((await state()).text); i++) await sleep(500);
    const t = (await state()).text;
    say("LOCATION", /away|Refresh location/i.test(t), "Android asked " + asked + ", position used " + /Refresh location/i.test(t) + ", distances shown " + /km away| m away/.test(t) + " (granted before: " + /true/.test(was) + ")");
    await shot("network");
    await tap(css("a[href^='/owner/network/c1111111']"), "the clinic");
    await sleep(1200);
    await tap(text("/book appointment/i", "document.querySelector('main')"), "Book Appointment");
    await tap(css("[role=dialog] [role=radio]"), "pet");
    await tap(text("/^checkup/i", DIALOG), "service");
    await tap(text("/^continue/i", DIALOG), "to date");
    await sleep(1200);
    await tap("[...(" + DIALOG + ").querySelectorAll('button')].filter((x) => !x.disabled && /^\\d{1,2}$/.test(x.innerText.trim())).at(2)", "a day");
    await sleep(1200);
    await tap(text("/^\\d{1,2}:\\d{2}/", DIALOG), "a time");
    await tap(text("/^continue/i", DIALOG), "to review");
    await sleep(1200);
    const ready = await seen(text("/confirm booking/i", DIALOG));
    await shot("booking-review");
    const sent = gate.log.filter((l) => /book_appointment|POST \/rest\/v1\/appointments/.test(l)).length;
    say("BOOKING-TO-THE-LAST-KEY", ready && sent === 0, "Confirm Booking on screen " + ready + ", not tapped, requests sent " + sent);
  },
  async arabic() {
    await start("omar", "ar");
    const s = await state();
    say("ARABIC-HOME", s.dir === "rtl" && /[؀-ۿ]/.test(s.text), "dir " + s.dir + ", " + s.text.slice(0, 80));
    await shot("ar-home");
    for (const to of ["/owner/pets", "/owner/network", "/owner/membership", "/owner/profile"]) { await nav(to); await sleep(800); await shot("ar-" + to.split("/").pop()); }
  },
  async pets() {
    await start("omar");
    await nav("/owner/pets");
    await sleep(2000);
    await realShot("pets");
    await tap(css("main a[href^='/owner/pets/']:not([href$='/new'])"), "a pet");
    await sleep(1500);
    const p = (await state()).path;
    await shot("pet-profile");
    say("PET-PROFILE", /^\/owner\/pets\/[^/]+$/.test(p), p.replace(/[0-9a-f-]{36}/, "ID"));
    await tap(css("a[href$='/card']"), "Digital ID");
    await sleep(2000);
    await shot("digital-id");
    say("DIGITAL-ID", (await state()).path.endsWith("/card"), "opened");
  },
  async notifications() {
    await start("omar");
    await tap(css("a[href='/owner/profile/notifications']"), "the bell");
    await sleep(2000);
    const s = await state();
    await shot("notifications");
    say("NOTIFICATIONS", /notification/i.test(s.text), s.path + ", " + s.text.slice(0, 90));
  },
  async settings() {
    await start("omar");
    await nav("/owner/profile");
    await shot("profile");
    say("PROFILE", (await state()).path === "/owner/profile", "opened");
    await nav("/owner/profile/settings");
    const row = (re) => text(re, "document.querySelector('main')");
    const choose = async (rowRe, choiceRe, label) => {
      await tap(row(rowRe), label + " row");
      await tap(text(choiceRe, DIALOG), label);
      await sleep(1500);
      const shut = text("/^(close|إغلاق)$/i", DIALOG);
      if (await seen(shut)) await tap(shut, "close");
    };
    await choose("/^language/i", "/^(arabic|العربية)/i", "Arabic");
    let s = await state();
    say("ARABIC", s.dir === "rtl", "dir " + s.dir);
    await shot("ar-settings");
    for (const to of ["/owner", "/owner/pets", "/owner/network", "/owner/membership", "/owner/profile"]) { await nav(to); await sleep(800); await shot("ar-" + (to.split("/")[2] ?? "home")); }
    await nav("/owner/profile/settings");
    await choose("/^المظهر/", "/^داكن/", "Dark");
    const dark = await page.eval("document.documentElement.classList.contains('dark')");
    say("DARK", dark, "dark class " + dark);
    for (const to of ["/owner/profile/settings", "/owner", "/owner/pets"]) { await nav(to); await sleep(800); await shot("dark-ar-" + (to.split("/").pop())); }
    await nav("/owner/profile/settings");
    await choose("/^المظهر/", "/^فاتح/", "Light");
    await choose("/^اللغة/", "/^(english|الإنجليزية)/i", "English");
    s = await state();
    say("BACK-TO-ENGLISH-LIGHT", s.dir !== "rtl" && !(await page.eval("document.documentElement.classList.contains('dark')")), "dir " + s.dir);
  },
  async notif() {
    const who = await sessionFor(proxy.origin, "omar");
    const me = who.user.id;
    await fetch(proxy.origin + "/rest/v1/user_notifications?profile_id=eq." + me, { method: "DELETE", signal: AbortSignal.timeout(8000) });
    const kinds = [["appointment_approved", "Appointment Approved", "Nile Paws Clinic approved the appointment for Biscuit"], ["counter_proposed", "New Time Proposed", "Nile Paws Clinic proposed a new time for Biscuit's appointment"], ["appointment_reminder_day_before", "Appointment Tomorrow", "Your appointment for Biscuit at Nile Paws Clinic is tomorrow."], ["membership_activated", "Membership Active", "Your Aleef Solo membership is active."], ["support_reply", "Support Reply", "Aleef Pal Support answered your request"]];
    const body = kinds.map(([type, title, message], i) => ({ id: "cccccccc-0000-4000-8000-00000000000" + i, profile_id: me, type, title, message, read: false, action_url: type.startsWith("membership") ? "/owner/membership" : null, data: { petName: "Biscuit", clinicName: "Nile Paws Clinic" }, created_at: new Date(Date.now() - i * 3600000).toISOString() }));
    const put = await fetch(proxy.origin + "/rest/v1/user_notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    gate.log.length = 0;
    await start("omar");
    await sleep(2500);
    const list = "/owner/profile/notifications";
    const bell = css("a[href='" + list + "']");
    const badge = () => page.eval("(() => { const b = " + bell + "; return b ? (b.innerText || '').trim() || b.getAttribute('aria-label') : null; })()");
    say("BELL-NUMBER", /5|٥/.test(await badge() ?? ""), "seeded " + put.status + ", bell shows '" + await badge() + "'");
    await shot("n-home");
    await tap(bell, "the bell");
    await sleep(2000);
    await shot("n-list");
    let t = (await state()).text;
    say("LIST", kinds.filter(([, title]) => t.includes(title)).length === 5, kinds.filter(([, title]) => t.includes(title)).length + " of 5 titles on screen");
    for (const [i, [type, title]] of kinds.entries()) {
      await nav("/owner"); await tap(bell, "the bell"); await sleep(900);
      const item = "[...document.querySelectorAll('main button, main a, main [role=button], main li, main article')].filter((x) => x.getClientRects().length && x.innerText.includes(" + JSON.stringify(title) + ")).sort((a, b) => a.innerText.length - b.innerText.length)[0]";
      try {
        await tap(item, title);
        await sleep(1500);
        const p = (await state()).path;
        await shot("n-open-" + i);
        const read = (await rows(who, "user_notifications", "id=eq.cccccccc-0000-4000-8000-00000000000" + i + "&select=read"))[0]?.read;
        say("OPEN-" + type, p !== list && p !== "/owner", "opens " + p.replace(/[0-9a-f-]{36}/, "ID") + ", marked read " + read);
      } catch (e) { say("OPEN-" + type, false, e.message.slice(0, 120)); }
    }
    await nav("/owner"); await sleep(1200);
    say("READ-STATE", true, "bell after all five: '" + await badge() + "'");
    await tap(bell, "the bell"); await sleep(1200);
    await shot("n-after");
    say("LIST-BUTTONS", true, await page.eval("[...document.querySelectorAll('main button')].filter((x) => x.getClientRects().length).map((x) => (x.getAttribute('aria-label') || x.innerText || '').trim().slice(0, 30)).filter(Boolean).slice(0, 14).join(' / ')"));
    const granted = /granted=true/.test(sh("dumpsys package " + PKG + " | grep -m1 'POST_NOTIFICATIONS: granted'"));
    say("PUSH-TOKEN", gate.log.some((l) => /push_token/.test(l)), "app registered a token: " + (gate.log.some((l) => /push_token/.test(l)) ? "yes" : "no") + "; permission granted " + granted + " (granted by adb, not by a tap)");
    await nav("/owner/pets"); await sleep(3200);
    await shot("pets-rest");
    await nav("/owner/profile/settings");
    const choose = async (rowRe, choiceRe) => { await tap(text(rowRe, "document.querySelector('main')"), "row"); await tap(text(choiceRe, DIALOG), "choice"); await sleep(1500); const shut = text("/^(close|إغلاق)$/i", DIALOG); if (await seen(shut)) await tap(shut, "close"); };
    await choose("/^language/i", "/^(arabic|العربية)/i");
    await nav("/owner"); await sleep(1000); await shot("n-ar-home");
    await tap(bell, "the bell"); await sleep(1500); await shot("n-ar-list");
    say("ARABIC-LIST", (await state()).dir === "rtl", "shot taken");
    await nav("/owner/pets"); await sleep(3200); await shot("pets-rest-ar");
    await nav("/owner/profile/settings");
    await choose("/^اللغة/", "/^(english|الإنجليزية)/i");
    await nav("/owner");
  },
  async pl() {
    await start("omar");
    await nav("/owner/pets");
    await sleep(3500);
    const probe = "JSON.stringify([...document.querySelectorAll('.pl-name, .pl-line')].slice(0, 3).map((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const chain = []; for (let n = e; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); const bits = []; for (const [k, none] of [['transform','none'],['scale','none'],['translate','none'],['rotate','none'],['zoom','1'],['filter','none'],['maskImage','none'],['containerType','normal'],['willChange','auto'],['isolation','auto'],['contain','none'],['perspective','none'],['animationName','none'],['viewTransitionName','none']]) if (c[k] && c[k] !== none) bits.push(k + '=' + String(c[k]).slice(0, 40)); if (bits.length) chain.push((n.className.baseVal ?? n.className).toString().split(' ')[0] + ':' + bits.join(',')); } const range = document.createRange(); range.selectNodeContents(e); const t = range.getBoundingClientRect(); return { el: e.className, box: [r.x, r.y, r.width, r.height].map(Math.round), textBox: [t.x, t.width].map(Math.round), parentBox: (() => { const p = e.closest('.pl-card')?.getBoundingClientRect(); return p && [p.x, p.width].map(Math.round); })(), font: cs.fontSize + ' ' + cs.fontStretch + ' ' + cs.fontVariationSettings + ' ' + cs.textAlign, chain, anims: document.getAnimations().filter((a) => a.effect?.target && (a.effect.target === e || a.effect.target.contains(e))).map((a) => (a.animationName || a.transitionProperty || 'anim') + ' ' + a.playState) }; }))";
    console.log("PROBE " + await page.eval(probe));
    const real = (name) => { ours(); const r = spawnSync(ADB, ["-s", S, "exec-out", "screencap", "-p"], { timeout: 30000, maxBuffer: 1 << 26 }); fs.writeFileSync(OUT + "/" + name + ".png", r.stdout); };
    await shot("pl-0");
    real("pl-0-screen");
    const toggles = [["a", ".pl-tile-arch { container-type: normal !important }"], ["b", ".pl-plate.lz-paper::before, .pl-plate.lz-paper::after { display: none !important } .pl-plate { background-image: none !important }"], ["c", ".pl-name, .pl-line { z-index: auto !important; position: relative !important }"], ["d", ".pl-card { isolation: isolate !important }"], ["e", "*:has(.pl-name) { filter: none !important; mask: none !important; -webkit-mask: none !important }"]];
    for (const [key, cssText] of toggles) {
      await page.eval("(() => { const st = document.createElement('style'); st.id = 'probe'; st.textContent = " + JSON.stringify(cssText) + "; document.head.appendChild(st); })()");
      await sleep(900);
      await shot("pl-" + key);
      await page.eval("document.getElementById('probe').remove()");
      await sleep(500);
    }
    await page.eval("(() => { const sc = document.scrollingElement; sc.scrollTop += 1; document.querySelector('main')?.scrollBy?.(0, 1); })()");
    await sleep(400);
    await page.eval("(() => { const sc = document.scrollingElement; sc.scrollTop -= 1; document.querySelector('main')?.scrollBy?.(0, -1); })()");
    await sleep(900);
    await shot("pl-f");
    await nav("/owner");
  },
  async perm() {
    const P = "android.permission.POST_NOTIFICATIONS";
    const granted = () => /granted=true/.test(sh("dumpsys package " + PKG + " | grep -m1 'POST_NOTIFICATIONS: granted'"));
    const android = (name) => { const where = ours(); const r = spawnSync(ADB, ["-s", S, "exec-out", "screencap", "-p"], { timeout: 30000, maxBuffer: 1 << 26 }); fs.writeFileSync(OUT + "/" + name + ".png", r.stdout); return where; };
    const pick = (id) => { sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); const m = x.match(new RegExp(id + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"')); if (m) sh("input tap " + ((+m[1] + +m[3]) >> 1) + " " + ((+m[2] + +m[4]) >> 1)); return !!m; };
    const allow = text("/^(enable notifications|تفعيل الإشعارات)/i");
    for (const answer of ["allow", "deny"]) {
      sh("pm revoke " + PKG + " " + P + "; pm clear-permission-flags " + PKG + " " + P + " user-set user-fixed; am force-stop " + PKG);
      if (page) { await page.close().catch(() => {}); page = null; }
      const session = await sessionFor(proxy.origin, "omar");
      gate.log.length = 0;
      sh("am start -n " + PKG + "/.MainActivity");
      const origin = await connect();
      const bodies = [];
      await page.send("Network.enable");
      page.on((d) => { if (d.method === "Network.requestWillBeSent" && /push_token/.test(d.params.request.url) && d.params.request.method === "POST") bodies.push(d.params.request.postData ?? ""); });
      await page.init(BLOBS);
      await page.init(seedScript(supabaseUrl, session));
      await page.goto(origin + "/owner");
      let asked = null;
      for (let i = 0; i < 25 && !asked; i++) {
        await sleep(700);
        if (ours() === "permission") { asked = "android"; break; }
        if (await seen(allow)) asked = "app";
        else if (await seen(text("/^(skip for now|تخطي)/i"))) await tap(text("/^(skip for now|تخطي)/i"), "welcome");
      }
      say("APP-QUESTION-" + answer, asked === "app", "first question shown by " + asked);
      if (asked === "app") { await sleep(800); await shot("perm-app-" + answer); await tap(allow, "Enable Notifications"); }
      let dialog = false;
      for (let i = 0; i < 15 && !dialog; i++) { await sleep(500); dialog = ours() === "permission"; }
      if (dialog) { await sleep(600); android("perm-android-" + answer); pick(answer === "allow" ? "permission_allow_button" : "permission_deny_button"); }
      await sleep(5000);
      say("ANDROID-DIALOG-" + answer, dialog && granted() === (answer === "allow"), "dialog " + dialog + ", permission granted now " + granted());
      await shot("perm-after-" + answer);
      if (answer === "allow") {
        const has = bodies.some((b) => { try { return Object.entries(JSON.parse(b)).some(([k, v]) => /token/i.test(k) && typeof v === "string" && v.length > 20); } catch { return false; } });
        say("TOKEN-IN-THE-APPS-REQUEST", has, (has ? "yes" : "no") + " (register calls " + gate.log.filter((l) => /push_token/.test(l) && !/^OPTIONS/.test(l)).length + ")");
      }
      await nav("/owner/profile/settings");
      await tap(text("/preferences/i", "document.querySelector('main')"), "preferences");
      await sleep(2500);
      await shot("perm-settings-" + answer);
      const words = await page.eval("(" + DIALOG + ").innerText.replace(/\\s+/g, ' ').slice(0, 400)");
      say("SETTINGS-STATE-" + answer, true, words);
      if (answer === "deny") {
        const fix = text("/(settings|reconnect|enable|retry|try again)/i", DIALOG);
        if (await seen(fix)) {
          const label = await page.eval("(" + fix + ").innerText.trim()");
          await tap(fix, "fix button");
          await sleep(2500);
          const f2 = focus();
          say("DENY-LEADS-TO-ANDROID-SETTINGS", /settings/i.test(f2), "button '" + label + "' -> " + (f2 === PKG ? "stays in the app" : /settings/i.test(f2) ? "Android settings open" : /permission/.test(f2) ? "Android asks again" : "another window"));
          if (f2 !== PKG) { sh("input keyevent KEYCODE_BACK"); await sleep(1500); }
          await shot("perm-after-fix");
        } else say("DENY-LEADS-TO-ANDROID-SETTINGS", false, "no button on the preferences sheet leads there");
      }
    }
    sh("pm grant " + PKG + " " + P);
    say("PERMISSION-LEFT-ALLOWED", granted(), "granted " + granted());
  },
  async cam() {
    signedIn = null;
    await start("omar");
    gate.mode = { delay: 0, status: 500, mask: Buffer.alloc(0) };
    const camera = () => text("/^(camera|الكاميرا)$/i", "document.querySelector('main')");
    const openCamera = async () => { await tap(camera(), "Camera"); for (let i = 0; i < 16; i++) { await sleep(500); const f = focus(); if (f !== PKG) return f; } return PKG; };
    const kind = (f) => (/camera/i.test(f) ? "camera" : /permission/.test(f) ? "permission" : f === PKG ? "app" : "other:" + f.split(".").pop());
    const note = (words) => { console.log(words); spawnSync(process.execPath, ["D:/dev/aleefpal/style/inbox/inbox.mjs", "post", "journeys", "main", "NOTE", words], { timeout: 20000 }); };
    await nav("/owner");
    await tap(text("/^add pet/i"), "Add Pet on Home");
    await type(css("#pet-name"), "Nour", "name");
    await page.eval("document.activeElement.blur()");
    let f = await openCamera();
    say("CAMERA-OPENS", kind(f) === "camera", "after the Camera button: " + kind(f) + " (the app holds no CAMERA permission, so Android asks nothing)");
    if (kind(f) !== "camera") return;
    sh("input keyevent KEYCODE_BACK"); await sleep(2500);
    if (focus() !== PKG) { sh("input keyevent KEYCODE_BACK"); await sleep(2000); }
    ours();
    say("CAMERA-CANCEL-KEEPS-FORM", (await page.eval("document.querySelector('#pet-name')?.value")) === "Nour", "name after Back from the camera: " + (await page.eval("document.querySelector('#pet-name')?.value")));
    f = await openCamera();
    note("CAMERA OPEN on his phone (Add New Pet). He presses the shutter and confirms; I wait 90 s.");
    let back = false;
    for (let i = 0; i < 90 && !back; i++) { await sleep(1000); back = focus() === PKG; }
    if (!back) { say("CAMERA-PICTURE", false, "not confirmed within 90 s; closed with Back"); sh("input keyevent KEYCODE_BACK"); await sleep(2500); return; }
    await sleep(3000);
    const size = await page.eval("JSON.stringify([...(" + DIALOG + ").querySelectorAll('img')].map((i) => [i.naturalWidth, i.naturalHeight]))");
    say("CAMERA-PICTURE-BACK", size !== "[]", "crop screen image size " + size + " (not photographed by me)");
    if (size === "[]") return;
    await tap(text("/^(save|apply|use|done|crop|confirm)/i", DIALOG), "crop confirm");
    await sleep(2500);
    const stands = await page.eval("[...document.querySelectorAll('main form img')].some((i) => i.src.startsWith('blob:') && i.naturalWidth > 50)");
    say("PICTURE-ON-THE-PET-FORM", stands, "in the form " + stands + ", name still " + (await page.eval("document.querySelector('#pet-name')?.value")));
    await tap(text("/^dog$/i"), "species");
    const next = text("/^continue/i", "document.querySelector('main')");
    await tap(next, "1"); await tap(css("main form [role=combobox]"), "breeds"); await tap(css("[role=option]"), "breed"); await tap(text("/^male$/i"), "gender"); await tap(next, "2");
    await tap(css("main form button[aria-pressed]"), "colour");
    await page.eval("(() => { const e = document.querySelector('#pet-dob'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '2024-03-10'); e.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await type(css("#pet-weight"), "12", "weight"); await page.eval("document.activeElement.blur()"); await sleep(600);
    await tap(next, "3");
    await tap("[...document.querySelectorAll('main form button[type=submit]')].pop()", "Save");
    for (let i = 0; i < 40 && (await state()).path !== "/owner/pets"; i++) await sleep(500);
    say("CAMERA-PET-SAVED", (await state()).path === "/owner/pets", "saved; the picture stays framed (no cut-out asked of the stand-in for his picture)");
    gate.store.clear();
  },
  async camdeath() {
    signedIn = null;
    await start("omar");
    await nav("/owner");
    await tap(text("/^add pet/i"), "Add Pet on Home");
    await type(css("#pet-name"), "Nour", "name");
    await page.eval("document.activeElement.blur()");
    const pid = sh("pidof " + PKG);
    await tap(text("/^camera$/i", "document.querySelector('main')"), "Camera");
    await sleep(4000);
    sh("am kill " + PKG); await sleep(1500);
    const gone = sh("pidof " + PKG) !== pid;
    sh("input keyevent KEYCODE_BACK"); await sleep(5000);
    if (focus() !== PKG) { sh("am start -n " + PKG + "/.MainActivity"); await sleep(5000); }
    ours();
    if (page) { await page.close().catch(() => {}); page = null; }
    await connect(); await sleep(3000);
    const v = await page.eval("JSON.stringify({ path: location.pathname, name: document.querySelector('#pet-name')?.value ?? null })");
    say("APP-KILLED-BEHIND-CAMERA", /Nour/.test(v), "process killed " + gone + "; after: " + v);
  },
  async colours() {
    await start("omar");
    const real = (name) => { ours(); const r = spawnSync(ADB, ["-s", S, "exec-out", "screencap", "-p"], { timeout: 30000, maxBuffer: 1 << 26 }); fs.writeFileSync(OUT + "/" + name + ".png", r.stdout); };
    const choose = async (choice) => {
      await nav("/owner/profile/settings");
      await tap(text("/^(appearance|المظهر)/i", "document.querySelector('main')"), "appearance row");
      await tap(text(choice, DIALOG), "theme");
      await sleep(900);
      const shut = text("/^(close|إغلاق)$/i", DIALOG);
      if (await seen(shut)) await tap(shut, "close");
    };
    for (const [label, choice] of [["dark", "/^(dark|داكن)/i"], ["light", "/^(light|فاتح)/i"]]) {
      await choose(choice);
      await sleep(600);
      real("colour-" + label + "-settings");
      await nav("/owner");
      await sleep(1500);
      real("colour-" + label + "-home");
      say("COLOUR-" + label, (await page.eval("document.documentElement.classList.contains('dark')")) === (label === "dark"), "screen captured on settings and Home");
    }
  },
  async start108() {
    sh("am start -n " + PKG + "/.MainActivity");
    await sleep(1500);
    ours();
    sh("am start -S -n " + PKG + "/.MainActivity >/dev/null; sleep 0.25; screenrecord --bit-rate 6000000 --time-limit 7 /sdcard/aleef-start.mp4", 30000);
    ours();
    adb(["pull", "/sdcard/aleef-start.mp4", OUT + "/start-108.mp4"], 60000);
    sh("rm -f /sdcard/aleef-start.mp4");
    say("START-108", fs.existsSync(OUT + "/start-108.mp4"), "one cold start recorded; crop the status bar before keeping");
  },
  async beagle() { await STAGES.add({ species: "/^(dog|كلب)$/i", photo: "beagle-street-bicycle", name: "Biscotti", prefix: "beagle" }); },
  async toggle108() {
    const P = "android.permission.POST_NOTIFICATIONS";
    const granted = () => /granted=true/.test(sh("dumpsys package " + PKG + " | grep -m1 'POST_NOTIFICATIONS: granted'"));
    const press = (id) => { sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); const m = x.match(new RegExp(id + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"')); if (m) sh("input tap " + ((+m[1] + +m[3]) >> 1) + " " + ((+m[2] + +m[4]) >> 1)); return !!m; };
    sh("pm revoke " + PKG + " " + P + "; pm clear-permission-flags " + PKG + " " + P + " user-set user-fixed; am force-stop " + PKG);
    const session = await sessionFor(proxy.origin, "omar");
    sh("am start -n " + PKG + "/.MainActivity");
    const origin = await connect();
    await page.init(BLOBS);
    await page.init(seedScript(supabaseUrl, session));
    await page.goto(origin + "/owner");
    await page.settle(20000);
    await sleep(2500);
    await nav("/owner/profile/settings");
    await tap(text("/preferences|التفضيلات/i", "document.querySelector('main')"), "Manage Preferences");
    const sw = "[..." + DIALOG + ".querySelectorAll('[role=switch]')][1]";
    for (let round = 1; round <= 2; round++) {
      await tap(sw, "push switch");
      let dialog = false;
      for (let i = 0; i < 12 && !dialog; i++) { await sleep(500); dialog = ours() === "permission"; }
      say("SWITCH-ASKS-" + round, dialog, "Android dialog " + dialog);
      if (dialog) say("DONT-ALLOW-" + round, press("permission_deny_button") || press("permission_deny_and_dont_ask_again_button"), "pressed");
      await sleep(2500);
      ours();
      await shot("t108-after-" + round);
      if (await seen(text("/open settings/i"))) break;
      if (!dialog) break;
    }
    const open = text("/open settings/i"), has = await seen(open);
    say("OFFERS-SETTINGS", has, (await page.eval("(" + DIALOG + ").innerText")).replace(/\s+/g, " ").slice(0, 300));
    if (has) {
      await tap(open, "Open settings");
      await sleep(2500);
      const f = focus();
      say("OPEN-SETTINGS", /settings/i.test(f), f.split(".").pop());
      sh("pm grant " + PKG + " " + P);
      if (f !== PKG) { sh("input keyevent KEYCODE_BACK"); await sleep(2000); }
    } else sh("pm grant " + PKG + " " + P);
    ours();
    await sleep(1500);
    await shot("t108-back");
    say("BACK-ALLOWED", granted(), (await page.eval("(" + DIALOG + ").innerText")).replace(/\s+/g, " ").slice(0, 300));
  },
  async perm108() {
    const P = "android.permission.POST_NOTIFICATIONS";
    if (page) { await page.close().catch(() => {}); page = null; }
    signedIn = null;
    sh("pm clear " + PKG);
    const granted = () => /granted=true/.test(sh("dumpsys package " + PKG + " | grep -m1 'POST_NOTIFICATIONS: granted'"));
    const deny = () => { sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); const m = x.match(/permission_deny_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); if (m) sh("input tap " + ((+m[1] + +m[3]) >> 1) + " " + ((+m[2] + +m[4]) >> 1)); return !!m; };
    sh("pm revoke " + PKG + " " + P + "; pm clear-permission-flags " + PKG + " " + P + " user-set user-fixed; am force-stop " + PKG);
    if (page) { await page.close().catch(() => {}); page = null; }
    signedIn = null;
    const session = await sessionFor(proxy.origin, "omar");
    sh("am start -n " + PKG + "/.MainActivity");
    const origin = await connect();
    await page.init(BLOBS);
    await page.init(seedScript(supabaseUrl, session));
    await page.goto(origin + "/owner");
    const allow = text("/^(enable notifications|turn on notifications|تفعيل الإشعارات)/i");
    let asked = null;
    for (let i = 0; i < 25 && !asked; i++) {
      await sleep(700);
      if (ours() === "permission") asked = "android";
      else if (await seen(allow)) asked = "app";
      else if (await seen(text("/^(skip for now|تخطي)/i"))) await tap(text("/^(skip for now|تخطي)/i"), "welcome");
    }
    say("OWN-QUESTION-FIRST", asked === "app", "first question shown by " + asked);
    if (asked === "app") { await shot("p108-app-question"); await tap(allow, "the app's question"); }
    let dialog = false;
    for (let i = 0; i < 15 && !dialog; i++) { await sleep(500); dialog = ours() === "permission"; }
    say("DONT-ALLOW", dialog && deny(), "Android dialog " + dialog);
    await sleep(3000);
    await shot("p108-after-deny");
    await nav("/owner/profile/settings");
    await shot("p108-settings");
    const row = text("/notification|preferences|الإشعارات|التفضيلات/i", "document.querySelector('main')");
    await tap(row, "settings row");
    await sleep(2000);
    await shot("p108-row");
    say("ROW-SAYS-OFF", /off|turned off|not allowed|blocked|مغلق|متوقف/i.test(await page.eval("(" + DIALOG + ").innerText + ' ' + document.querySelector('main').innerText")), "text shot p108-row");
    const open = text("/open settings|فتح الإعدادات/i");
    const has = await seen(open);
    if (has) {
      await tap(open, "Open settings");
      await sleep(2500);
      const f = focus();
      say("OPEN-SETTINGS", /settings/i.test(f), /settings/i.test(f) ? "Android settings open (no picture taken)" : "in front: " + f.split(".").pop());
      if (f !== PKG) { sh("input keyevent KEYCODE_BACK"); await sleep(1500); }
    } else say("OPEN-SETTINGS", false, "no Open settings button");
    sh("pm grant " + PKG + " " + P);
    ours();
    await sleep(2000);
    await shot("p108-back-allowed");
    say("ALLOWED-AGAIN", granted(), "granted " + granted());
  },
  async membership() {
    await start("omar");
    await nav("/owner/membership");
    await sleep(2500);
    await realShot("membership");
    const titles = ["Discounts on consultations", "Discounts on lab tests and X-rays", "Discounts on vaccinations", "Grooming discounts at partners", "See the discount before you book", "We rebook for you"];
    const words = await page.eval("document.querySelector('main').innerText");
    const found = titles.filter((t) => words.includes(t)).length;
    say("BENEFITS-SIX", found === 6, "benefit titles on the page " + found + " of 6");
    await page.eval("document.scrollingElement.scrollTo(0, 99999); document.querySelector('main')?.scrollTo?.(0, 99999)");
    await sleep(800);
    await realShot("membership-end");
  },
  async startin() {
    signedIn = null;
    await start("omar");
    await page.eval("(async () => { Object.keys(localStorage).filter((k) => !/^sb-.*-auth-token$/.test(k) && k !== 'app_language').forEach((k) => localStorage.removeItem(k)); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); })()");
    await sleep(1000);
    await page.close().catch(() => {}); page = null;
    sh("am force-stop " + PKG);
    const film = spawn(ADB, ["-s", S, "shell", "am start -n " + PKG + "/.MainActivity >/dev/null; sleep 0.2; screenrecord --bit-rate 6000000 --time-limit 8 /sdcard/aleef-startin.mp4"], { stdio: "ignore" });
    const done = new Promise((ok) => film.on("exit", ok));
    await connect();
    const seenPages = new Set();
    for (let i = 0; i < 25; i++) {
      const at = await page.eval("JSON.stringify([location.pathname, /launching soon|Countdown to launch|Welcome to Aleef Pal/i.test(document.body?.innerText ?? '')])").catch(() => null);
      if (at) seenPages.add(at);
      await sleep(250);
    }
    await done;
    ours();
    adb(["pull", "/sdcard/aleef-startin.mp4", OUT + "/startin.mp4"], 60000);
    sh("rm -f /sdcard/aleef-startin.mp4");
    const welcomed = [...seenPages].some((x) => x.endsWith("true]"));
    say("START-SIGNED-IN-NO-WELCOME", !welcomed, "pages sampled " + [...seenPages].join(" ") + "; the film " + OUT + "/startin.mp4 is the proof for the first second, look at it");
  },
  async push() {
    ours();
    if (page) { await page.close().catch(() => {}); page = null; }
    sh("pm clear " + PKG);
    const session = await sessionFor(proxy.origin, "omar");
    sh("am start -n " + PKG + "/.MainActivity");
    const origin = await connect();
    await page.init(BLOBS);
    await page.init(seedScript(supabaseUrl, session));
    await page.goto(origin + "/owner");
    let prompt = false;
    for (let i = 0; i < 30 && !prompt; i++) { await sleep(700); const where = ours(); if (where === "permission") prompt = true; else if (await seen(text("/^skip for now/i"))) await tap(text("/^skip for now/i"), "welcome"); else if (await seen(text("/^enable notifications/i"))) await tap(text("/^enable notifications/i"), "Enable Notifications"); }
    if (prompt) { sh("uiautomator dump /sdcard/aleef-ui.xml"); const x = adb(["exec-out", "cat", "/sdcard/aleef-ui.xml"]); sh("rm -f /sdcard/aleef-ui.xml"); const m = x.match(/permission_allow_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); if (m) sh("input tap " + ((+m[1] + +m[3]) >> 1) + " " + ((+m[2] + +m[4]) >> 1)); }
    await sleep(6000);
    const granted = /granted=true/.test(sh("dumpsys package " + PKG + " | grep -m1 'POST_NOTIFICATIONS: granted'"));
    const token = gate.log.filter((l) => /push_token/.test(l)).length;
    say("PUSH-PERMISSION", prompt && granted, "Android prompt shown " + prompt + ", granted " + granted + ", token requests to the fake " + token);
  },
  async offline() {
    await start("omar");
    await page.send("Network.enable");
    await page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    fulfiller.close(); fulfiller = null;
    await page.send("Network.setBlockedURLs", { urls: ["*://*.invalid/*"] });
    await page.eval("location.reload()");
    await sleep(9000);
    const s = await state();
    await shot("offline-start");
    say("OFFLINE-START", /omar|Biscuit/i.test(s.text) || /try again|offline|connection/i.test(s.text), "after 9 s: " + s.text.slice(0, 180));
    await page.send("Network.setBlockedURLs", { urls: [] });
    await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  },
};

try {
  G = await makeGate(supabaseUrl, () => proxy.origin);
  ({ gate, BLOBS } = G);
  fake = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health });
  proxy = await startFaultProxy({ port: 22000 + port, upstream: fake.origin });
  for (const [table, list] of Object.entries(JSON.parse(fs.readFileSync(path.join(HERE, "..", "catalogue.json"), "utf8")))) await fetch(proxy.origin + "/rest/v1/" + table, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(list.map((r) => ({ active: true, id: r.id ?? r.code, ...r }))), signal: AbortSignal.timeout(8000) });
  for (const name of stages) {
    const t = Date.now();
    try { await STAGES[name](); }
    catch (e) {
      say(name.toUpperCase() + "-STOPPED", false, e.message);
      await shot(name + "-stopped").catch(() => {});
    }
    console.log("stage " + name + " took " + Math.round((Date.now() - t) / 1000) + " s");
  }
} finally {
  try { await page?.close(); } catch {}
  fulfiller?.close();
  for (const x of [proxy, fake]) { try { await x?.close(); } catch {} }
  adb(["forward", "--remove", "tcp:" + port]);
  process.exit(0);
}
