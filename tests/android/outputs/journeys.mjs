import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, "..", "..", "app", "aleef-user-app", "src");
const PHOTOS = path.join(HERE, "..", "photos");
const byTextIn = (scope, re, sel = "button,a,[role=button],[role=option],[role=tab],[role=radio],[role=menuitem]") => "[...(" + scope + ").querySelectorAll(" + JSON.stringify(sel) + ")].filter((x) => x.getClientRects().length && !x.disabled).find((x) => " + re + ".test((x.innerText || x.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()))";
export const byText = (re, sel) => byTextIn("document", re, sel);
export const byCss = (css) => "[...document.querySelectorAll(" + JSON.stringify(css) + ")].find((x) => x.getClientRects().length)";
const DIALOG = "([...document.querySelectorAll('[role=dialog],[role=alertdialog]')].pop() || document.createElement('div'))";
const D_LOG = path.join(os.tmpdir(), "flow-log.json");
const CUT = "img.lz-pet-c__cut, .ds-petcut--rise img, img.ds-petcut--rise, .ds-petcut--ears img";

function words(lang) {
  const all = {};
  const read = (f) => { if (fs.existsSync(f)) Object.assign(all, JSON.parse(fs.readFileSync(f, "utf8"))); };
  read(SRC + "/shared/i18n/common." + lang + ".json");
  for (const d of fs.readdirSync(SRC + "/features")) read(SRC + "/features/" + d + "/locales/" + lang + ".json");
  return (key) => { if (!all[key]) throw new Error("no locale key " + key); return "/^" + all[key].replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "/i"; };
}
const maskFor = (file) => fs.readFileSync(path.join(HERE, "..", "masks", file.split("/").pop().replace(/\.(jpg|webp)$/, "") + ".png"));
export function journeys(h) {
  const lang = h.lang, T = words(lang), tag = (j) => j + "-" + lang;
  const at = async () => (await h.state()).path;
  const main = (re) => byTextIn("document.querySelector('main') || document.body", re);
  const dlg = (re) => byTextIn(DIALOG, re);
  const tap = (finder, what) => h.touch(finder, what);
  const settle = async () => { await h.sleep(900); await h.page().settle(8000); };
  const nav = async (to) => {
    const path = await at();
    if (path === to) return;
    const link = byCss("nav a[href='" + to + "']");
    if (await h.look(link)) await tap(link, "tab " + to);
    else { await h.page().eval("history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', " + JSON.stringify(to) + "); dispatchEvent(new PopStateEvent('popstate', { state: history.state }))"); }
    await settle();
    if (h.red) await welcome(tag(h.journey));
  };
  const rows = async (session, table, query) => (await fetch(h.proxyOrigin() + "/rest/v1/" + table + "?" + query, { headers: { authorization: "Bearer " + session.access_token }, signal: AbortSignal.timeout(8000) })).json();
  const check = async (id, name, ok, detail) => h.record(id, name, !!ok, detail + "; on " + await at(), { shot: await h.shot(id + "-" + name) });
  const toasts = () => h.page().eval("[...document.querySelectorAll('[data-sonner-toast]')].map((x) => x.innerText).join(' | ')");
  const has = async (re) => new RegExp(re.slice(1, re.lastIndexOf("/")), "i").test((await h.state()).text);
  const welcome = async (id) => {
    for (let i = 0; i < 3; i++) {
      const skip = byText("/^(" + T("onboarding_skip").slice(2, -2) + "|not now|ليس الآن)/i");
      if (!await h.waitFor("a first-run sheet", () => h.look(skip), 25000).catch(() => null)) return;
      await tap(skip, "close a first-run sheet"); h.record(id, "FIRST-RUN-SHEET-" + (i + 1) + "-CLOSED", true, "closed by its own button"); await settle();
    }
  };
  const signIn = async (persona) => {
    const e = await h.type(byCss("input[type=email], #email"), persona + "@example.com", "email"); await h.hideKeyboard();
    const p = await h.type(byCss("input[type=password]"), "Passw0rd!test", "password"); await h.hideKeyboard();
    await tap(byCss("form button[type=submit]"), "Sign in"); await h.sleep(4000);
    return e.ok && p.ok;
  };
  const begin = async (persona) => {
    await h.start({ lang, route: "/auth/login" });
    const session = await h.sessionFor(persona);
    await h.setLanguage(session, lang);
    await signIn(persona);
    await welcome(persona);
    h.videoStart(tag(h.journey));
    return session;
  };
  const cutShown = () => h.page().waitFor("!!document.querySelector(" + JSON.stringify(CUT) + ")", 25000).then(() => true, () => false);
  const api = async (method, path, body) => {
    const r = await fetch(h.proxyOrigin() + "/rest/v1/" + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(method + " " + path + " answered " + r.status);
  };
  const forget = () => h.page().eval("Object.keys(localStorage).filter((k) => !/^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)); indexedDB.databases().then((d) => Promise.all(d.map((x) => indexedDB.deleteDatabase(x.name)))); 1");
  const signOutBehindItsBack = () => h.page().eval("Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)); 1");
  const persisted = async (takes, evaluate) => {
    const saved = [];
    if (h.red) {
      for (const { table, query, patch } of takes) {
        const kept = await (await fetch(h.proxyOrigin() + "/rest/v1/" + table + "?" + query + "&select=*", { signal: AbortSignal.timeout(8000) })).json();
        saved.push({ table, kept, patch });
        await api(patch ? "PATCH" : "DELETE", table + "?" + query, patch);
      }
      await forget();
    }
    await h.reopen(); await settle();
    if (h.red) await welcome(tag(h.journey));
    await evaluate();
    if (!h.red) return;
    for (const { table, kept, patch } of saved) {
      if (patch) for (const row of kept) await api("PATCH", table + "?id=eq." + row.id, row);
      else if (kept.length) await api("POST", table, kept);
    }
    await h.reopen(); await settle();
  };
  const bytes = () => h.gate.seen.map((x) => x.what + (x.bytes ? " " + Math.round(x.bytes / 1024) + " KB" : "") + (x.reasons?.length ? " (" + x.reasons.join("; ") + ")" : "")).join(", ");

  async function addPet(id, session, name, file, { emptyNameFirst = false } = {}) {
    await h.page().eval("window.__cut = []; addEventListener('pet-cutout:report', (e) => window.__cut.push(e.detail.replace(/[0-9a-f-]{36}/g, 'ID').slice(0, 180))); 1");
    await tap(main(T("add_pet_card_title")), "Add Pet on Home"); await settle();
    const next = main(T("add_pet_continue"));
    if (emptyNameFirst) {
      if (!h.red) await tap(next, "Next with an empty name");
      await h.sleep(500);
      const said = await toasts();
      await check(id, "EMPTY-NAME-ERROR-IN-WORDS", said && await h.look(byCss("#pet-name")), "message: " + (said || "none"));
      await h.sleep(3500);
    }
    const t = await h.type(byCss("#pet-name"), name, "the name field");
    if (h.red) await h.type(byCss("#pet-name"), "x", "the name field");
    const shown = (await h.look(byCss("#pet-name")))?.value;
    await check(id, "NAME-TYPED", t.ok && shown === name, "value '" + shown + "'");
    if (h.red) await h.type(byCss("#pet-name"), name, "the name field");
    if (h.mode !== "browser") await check(id, "KEYBOARD-LEAVES-FIELD-VISIBLE", t.kb && t.visible, "field visible with the keyboard up: " + t.visible);
    await h.hideKeyboard();
    h.videoStop();
    if (!file.includes("no-animal")) h.gate.mode = { ...h.gate.mode, mask: maskFor(file) };
    await h.pickPhoto(main(T("add_pet_upload_photo")), file);
    await tap(dlg("/^(save|apply|use|done|crop|confirm|حفظ|تأكيد|تطبيق|استخدام|قص)/i"), "crop confirm");
    await h.sleep(2000);
    h.videoStart(tag(h.journey));
    await tap(main("/^(dog|كلب)$/i"), "species");
    await tap(next, "Next to breed");
    await tap(byCss("main form [role=combobox]"), "breed list");
    await tap(byCss("[role=option]"), "first breed");
    await tap(main("/^(male|ذكر)$/i"), "gender");
    await tap(next, "Next to colour");
    await tap(byCss("main form button[aria-pressed]"), "colour");
    await h.pickDate(byCss("#pet-dob"), "2024-03-10");
    const w = await h.type(byCss("#pet-weight"), "12", "weight");
    if (h.red) await h.type(byCss("#pet-weight"), "3", "weight");
    const weighs = (await h.look(byCss("#pet-weight")))?.value;
    await check(id, "WEIGHT-TYPED", w.ok && weighs === "12", "value " + weighs);
    if (h.red) await h.type(byCss("#pet-weight"), "12", "weight");
    await h.hideKeyboard();
    await tap(next, "Next to review");
    await tap("[...document.querySelectorAll('main form button[type=submit]')].pop()", "Save");
    await h.waitFor("the pets list", async () => (await at()) === "/owner/pets", 30000);
    await settle();
    const row = (await rows(session, "pets", "owner_id=eq." + session.user.id + "&select=*")).find((r) => r.name === name);
    await check(id, "SAVED-ON-LIST-AND-IN-THE-FAKE", row && (await h.state()).text.includes(name), row ? "species " + row.species + ", born " + row.date_of_birth + ", weight " + row.weight : "no row");
    await persisted([{ table: "pets", query: "id=eq." + row.id, patch: { name: "Gone" } }], async () => {
      await nav("/owner"); await nav("/owner/pets");
      const [kept] = await rows(session, "pets", "id=eq." + row.id + "&select=*");
      const seen = (await h.state()).text.includes(name);
      if (!seen) fs.writeFileSync(D_LOG, await (await fetch(h.proxyOrigin() + "/__flow/log")).text());
      await check(id, "THERE-AFTER-RELOAD-" + name, seen && kept?.name === name && Number(kept.weight) === 12 && kept.species === "dog", "on screen " + seen + "; in the fake name " + kept?.name + ", weight " + kept?.weight + ", species " + kept?.species);
    });
    return row;
  }

  const idCard = async (id, pet) => {
    await nav("/owner"); await nav("/owner/pets/" + pet.id + "/card"); await h.sleep(2500);
    const looks = JSON.parse(await h.page().eval("JSON.stringify({ cut: !!document.querySelector('.pid__stage img'), lip: !!document.querySelector('.ds-petcut__lip'), card: !!document.querySelector('.pid') })"));
    await check(id, "ID-CARD", looks.card && looks.cut && !looks.lip, "card " + looks.card + ", the cut pet on it " + looks.cut + ", white strip " + looks.lip);
    await h.page().eval("(() => { window.__saved = []; const real = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__saved.push(this.href); return; } return real.call(this); }; })()");
    await tap(byText(T("id_download_card")), "Download on the card");
    const saved = await h.waitFor("the saved picture", () => h.page().eval("(async () => { const href = window.__saved[0]; if (!href || href.startsWith('data:')) return href ?? null; const b = await (await fetch(href)).blob(); return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); }); })()"), 15000).catch(() => null);
    const png = saved ? Buffer.from(saved.split(",")[1], "base64") : null;
    const said = await toasts();
    if (png) fs.writeFileSync((await h.shot(id + "-ID-CARD-TOAST")).replace(/ID-CARD-TOAST\.png$/, "ID-CARD-FILE.png"), png);
    await check(id, "ID-CARD-SAVED", !!png && png.readUInt32BE(16) === 960 && png.length > 50000, (png ? png.readUInt32BE(16) + "x" + png.readUInt32BE(20) + ", " + Math.round(png.length / 1024) + " KB" : "no picture") + "; says " + said);
    await nav("/owner"); await settle();
  };
  const journeysById = {
    async J1() {
      const id = tag("J1");
      const session = await begin("karim");
      h.gate.seen = [];
      h.gate.mode = { delay: 0, status: h.red ? 500 : 0 };
      const row = await addPet(id, session, "Biscotti", PHOTOS + "/beagle-street-bicycle.jpg", { emptyNameFirst: true });
      const cut = await cutShown();
      await check(id, "CUT-OUT-ON-LIST", cut, "record " + JSON.stringify([...h.gate.cuts.values()].map((c) => c.meta)).replace(/https?:[^\"]*/g, "URL").slice(0, 320) + "; " + bytes() + "; calls " + h.gate.log.filter((l) => /cutout|pet-mask|pet-images/.test(l)).slice(-6).join(" , ") + "; app says " + await h.page().eval("JSON.stringify((window.__cut || []).slice(-3))"));
      await persisted([{ table: "pets", query: "id=eq." + row.id, patch: { name: "Gone" } }], async () => {
        await nav("/owner"); await nav("/owner/pets");
        await tap(byCss("a[href='/owner/pets/" + row.id + "']"), "the pet's card"); await settle();
        await check(id, "IN-PROFILE", (await h.state()).text.includes("Biscotti"), "cut picture " + await cutShown());
        await tap(byCss("a[href='/owner/pets/" + row.id + "/card']"), "View ID Card"); await settle(); await h.sleep(1500);
        const drawn = await h.page().eval("JSON.stringify([...document.querySelectorAll('main img, main image, main canvas')].filter((x) => x.getClientRects().length).map((x) => x.tagName + ':' + (x.getAttribute('class') || '') + ':' + (x.naturalWidth || 0)))");
        await check(id, "DIGITAL-ID", (await at()).endsWith("/card") && (await h.state()).text.includes("Biscotti") && /cut/i.test(drawn), "pictures on the card " + drawn.slice(0, 260));
        await nav("/owner");
        await check(id, "ON-HOME", (await h.state()).text.includes("Biscotti"), "cut picture " + await cutShown());
      });
    },
    async J2() {
      const id = tag("J2");
      const session = await begin("omar");
      const [pet] = await rows(session, "pets", "owner_id=eq." + session.user.id + "&select=*&order=name");
      await nav("/owner/pets");
      await tap(byCss("a[href='/owner/pets/" + pet.id + "']"), "the pet's card"); await settle();
      await tap(main(T("add_record_button")), "Add Record"); await h.sleep(800);
      const t = await h.type(byCss("#growth_weight"), "17", "weight entry"); await h.hideKeyboard();
      await tap(dlg(T("add_record_button")), "save the weight"); await settle();
      const growth = await rows(session, "pet_growth", "pet_id=eq." + pet.id + "&select=*");
      await check(id, "WEIGHT-ENTRY-SAVED", t.ok && growth.some((g) => Number(g.weight_kg ?? g.weight) === 17), "rows in the fake " + growth.length);
      await persisted([{ table: "pet_growth", query: "pet_id=eq." + pet.id }, { table: "pets", query: "id=eq." + pet.id, patch: { weight: 3 } }], async () => {
        const kept = (await rows(session, "pet_growth", "pet_id=eq." + pet.id + "&select=*")).some((g) => Number(g.weight_kg ?? g.weight) === 17);
        const seen = await has("/(^|\\D)(17|١٧)([.,]0)?\\s*(kg|كجم|كغ|كيلو)/");
        await check(id, "WEIGHT-STAYS-AFTER-REOPEN", kept && seen, "17 kg on screen " + seen + ", in the fake " + kept);
      });
      await tap(byCss("a[href='/owner/pets/" + pet.id + "/edit']"), "Edit Pet"); await settle();
      await tap(main(T("request_pet_changes")), "Request Changes"); await h.sleep(800);
      await tap(byCss("#pet-change-kind"), "what to change"); await tap(byText("/name|الاسم|اسم/i", "[role=option]"), "the name change kind"); await h.sleep(500);
      const field = byCss("[role=dialog] input:not([type=file]):not([type=date]), [role=dialog] textarea");
      if (await h.look(field)) { await h.type(field, "Bruno", "the new value"); await h.hideKeyboard(); }
      await tap(dlg(T("pet_request_submit")), "Send request"); await settle();
      const said = await toasts();
      const mine = "profile_id=eq." + session.user.id;
      const asked = async () => (await rows(session, "support_requests", mine + "&select=*")).find((r) => /Name Change/i.test(r.subject) && /Bruno/.test(r.message));
      const sent = await asked();
      await check(id, "EDIT-REQUEST-SENT", sent && !(await h.look(byCss("#pet-change-kind"))), "row in the fake " + !!sent + "; toast: " + said);
      await persisted([{ table: "support_requests", query: mine }], async () => {
        await nav("/owner/profile"); await nav("/owner/profile/get-help");
        const seen = !!sent && (await h.state()).text.includes(sent.subject);
        await check(id, "EDIT-REQUEST-AFTER-RELOAD", seen && await asked(), "subject listed in My Requests " + seen + ", in the fake " + !!(await asked()));
      });
    },
    async J3() {
      const id = tag("J3");
      const session = await begin("omar");
      const hours = JSON.stringify(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, hours: "10:00 AM - 8:00 PM" })));
      await fetch(h.proxyOrigin() + "/rest/v1/clinics?id=eq.c1111111-1111-4111-8111-111111111111", { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + session.access_token }, body: JSON.stringify({ working_hours: hours }), signal: AbortSignal.timeout(8000) });
      await nav("/owner/network");
      const s = await h.type(byCss("input[placeholder]"), h.red ? "Zzzz" : "Nile", "clinic search"); await h.hideKeyboard(); await settle();
      const found = !!(await h.look(byCss("a[href^='/owner/network/c1111111']")));
      await check(id, "SEARCH", s.ok && found, "typed " + s.got + ", the Nile clinic is listed " + found);
      if (h.red) { await h.type(byCss("input[placeholder]"), "Nile", "clinic search"); await h.hideKeyboard(); await settle(); }
      const answered = async () => (await has(T("location_sorted_nearest").replace("/^", "/"))) || (await has(T("location_no_partner_coordinates").replace("/^", "/")));
      const earlier = await answered();
      const ask = main(T("location_use_mine").replace("/^", "/"));
      if (!h.red && await h.look(ask)) await tap(ask, "Use my location");
      await h.sleep(5000);
      const now = await answered();
      await check(id, "LOCATION-ANSWERED", now, "located words on the list: before the tap " + earlier + ", after " + now);
      await tap(byCss("a[href^='/owner/network/c1111111']"), "the clinic"); await settle();
      const before = (await rows(session, "appointments", "select=id")).length;
      await tap(main("/book appointment|حجز موعد/i"), "Book Appointment"); await h.sleep(800);
      await tap(byCss("[role=dialog] [role=radio]"), "pet");
      await tap(dlg("/^(checkup|كشف|فحص)/i"), "service");
      await tap(dlg("/^(continue|next|متابعة|المتابعة|التالي)/i"), "Continue to date"); await h.sleep(1500);
      await tap("[...(" + DIALOG + ").querySelectorAll('button[aria-pressed], [role=gridcell] button, button')].filter((x) => !x.disabled && /^\\d{1,2}$/.test(x.innerText.trim())).at(2)", "a day");
      await h.sleep(1500);
      await tap(dlg("/^\\d{1,2}:\\d{2}/"), "a time");
      await tap(dlg("/^(continue|متابعة|التالي)/i"), "Continue to review"); await h.sleep(800);
      await tap(dlg(T("confirm_booking")), "Confirm Booking"); await h.sleep(3000);
      const after = await rows(session, "appointments", "select=*");
      await check(id, "BOOKED-IN-THE-FAKE", after.length === before + 1, before + " -> " + after.length);
      const close = dlg("/^(done|close|تم|إغلاق)$/i");
      if (await h.look(close)) await tap(close, "close the booking");
      const old = new Set((await rows(session, "appointments", "select=id")).map((a) => a.id));
      const booked = after.at(-1);
      const mineNow = async () => (await rows(session, "appointments", "id=eq." + booked.id + "&select=*"))[0];
      await persisted([{ table: "appointments", query: "id=eq." + booked.id }], async () => {
        await nav("/owner"); await nav("/owner/appointments");
        const kept = await mineNow();
        const cancel = !!(await h.look(main(T("cancel_appointment"))));
        await check(id, "IN-MY-APPOINTMENTS", kept && cancel && await has("/Nile|النيل/"), "after a reload: row in the fake " + !!kept + " of " + old.size + ", Cancel button on screen " + cancel);
      });
      const buttons = () => h.page().eval("[...document.querySelectorAll('main button')].filter((x) => x.getClientRects().length && " + T("cancel_appointment") + ".test(x.innerText.trim())).length");
      const offered = await buttons();
      await tap(main(T("cancel_appointment")), "Cancel Appointment"); await h.sleep(800);
      const why = byCss("[role=alertdialog] textarea, [role=dialog] textarea");
      if (await h.look(why)) { await h.type(why, "Test", "reason"); await h.hideKeyboard(); }
      await tap(dlg("/cancel appointment|yes|نعم|إلغاء الموعد/i"), "confirm the cancellation"); await settle();
      const end = await rows(session, "appointments", "select=*");
      const gone = end.find((a) => a.status === "cancelled");
      await check(id, "CANCELLED", !!gone, "statuses " + end.map((a) => a.status).join(",") + "; toast " + await toasts());
      await persisted([{ table: "appointments", query: "id=eq." + (gone?.id ?? booked.id), patch: { status: "pending" } }], async () => {
        const [kept] = await rows(session, "appointments", "id=eq." + (gone?.id ?? booked.id) + "&select=*");
        const left = await buttons();
        await check(id, "CANCEL-STAYS-AFTER-RELOAD", kept?.status === "cancelled" && left === offered - 1, "status in the fake " + kept?.status + ", Cancel buttons on screen " + offered + " -> " + left);
      });
    },
    async J4() {
      const id = tag("J4");
      const { user } = await begin("omar");
      for (const outcome of ["paid", "failed"]) {
        if (outcome === "failed") { await fetch(h.proxyOrigin() + "/__dev/reset", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(8000) }); await begin("omar"); }
        await nav("/owner"); await nav("/owner/membership");
        await tap(main(T("subscribe_now_button")), "Subscribe Now").catch(async () => { await tap(main("/select plan|اختر/i"), "Select Plan"); await tap(main(T("subscribe_now_button")), "Subscribe Now"); });
        await h.sleep(1500);
        await tap(dlg("/Biscuit|Sesame/"), "the pet for the membership"); await h.sleep(500);
        for (let step = 0; step < 3 && !(await h.look(dlg(T("pay_with_card")))); step++) { await tap(dlg("/^(confirm|continue|proceed|next|تأكيد|متابعة|المتابعة|التالي)/i"), "next membership step " + step); await h.sleep(1200); }
        await h.sleep(1200);
        const card = dlg(T("pay_with_card"));
        const chosen = () => h.page().eval("!!(" + DIALOG + ").querySelector('[role=radio][aria-checked=true]')");
        for (let i = 0; i < 4 && !(await chosen()); i++) { await h.sleep(800); if (await h.look(card)) await tap(card, "card"); }
        const picked = await chosen();
        h.gate.orderRef = null;
        if (!h.red) await tap(dlg(T("continue_to_payment")), "Continue to Payment");
        await h.sleep(5000);
        await check(id, "PAYMENT-STARTED-" + outcome, !!h.gate.orderRef, "payment intention reached the fake: " + !!h.gate.orderRef + ", card chosen " + picked + "; calls " + h.gate.log.slice(-4).join(" , ") + "; toast " + await toasts());
        await h.returnFromPayment(h.red ? (outcome === "paid" ? "failed" : "paid") : outcome, h.gate.orderRef ?? "none");
        await h.sleep(7000);
        const s = await h.state();
        await check(id, "RETURN-" + outcome, outcome === "paid" ? !/fail|cancel|wrong|فشل/i.test(s.text) : /fail|cancel|wrong|pending|فشل|إلغاء/i.test(s.text), "page says: " + s.text.slice(0, 160));
        if (outcome !== "paid") continue;
        await persisted([{ table: "memberships", query: "user_id=eq." + user.id }], async () => {
          await nav("/owner"); await nav("/owner/membership");
          const kept = await (await fetch(h.proxyOrigin() + "/rest/v1/memberships?user_id=eq." + user.id + "&select=*", { signal: AbortSignal.timeout(8000) })).json();
          const seen = await has(T("valid_until").replace("/^", "/"));
          await check(id, "MEMBERSHIP-SAVED", kept.length === 1 && kept[0].status === "active" && seen, "after a reload: rows " + JSON.stringify(kept.map((m) => [m.plan_name, m.status, m.price, m.expiry_date])) + ", card with its end date on screen " + seen);
        });
      }
    },
    async J5() {
      const id = tag("J5");
      const session = await begin("omar");
      await nav("/owner/profile");
      await tap(main(T("edit_profile_button")), "Edit"); await settle();
      const n = await h.type(byCss("#edit-first-name"), "Sherif", "first name"); await h.hideKeyboard();
      h.videoStop();
      await tap(main("/change photo|تغيير الصورة/i"), "Change Photo"); await h.sleep(800);
      await h.pickPhoto(byText("/gallery|المعرض|معرض/i"), PHOTOS + "/macaw-perch.jpg");
      const crop = dlg("/^(save|apply|use|done|crop|confirm|حفظ|تأكيد|تطبيق)/i");
      if (await h.look(crop)) await tap(crop, "crop confirm");
      await h.sleep(2000); h.videoStart(tag("J5"));
      await tap(main(T("save_button")), "Save"); await h.sleep(3000);
      const [p] = await rows(session, "profiles", "id=eq." + session.user.id + "&select=*");
      await check(id, "NAME-AND-PICTURE-SAVED", n.ok && p.first_name === "Sherif" && !!p.avatar_url, "first_name " + p.first_name + ", picture " + !!p.avatar_url);
      const me = "id=eq." + session.user.id;
      await persisted([{ table: "profiles", query: me, patch: { first_name: "Gone", avatar_url: null } }], async () => {
        await nav("/owner"); await nav("/owner/profile"); await settle();
        const [kept] = await rows(session, "profiles", me + "&select=*");
        const seen = (await h.state()).text.includes("Sherif");
        await check(id, "NAME-STAYS-AFTER-RELOAD", seen && kept.first_name === "Sherif" && !!kept.avatar_url, "on screen " + seen + "; in the fake " + kept.first_name + ", picture " + !!kept.avatar_url);
      });
      await nav("/owner/profile/settings");
      for (const [row, choice, test] of [["/^(language|اللغة)/i", "/^(arabic|العربية)/i", (s) => s.dir === "rtl"], ["/^(اللغة|language)/i", "/^(english|الإنجليزية)/i", (s) => s.dir !== "rtl"], ["/^(appearance|المظهر)/i", "/^(dark|داكن)/i", (s) => s.dark], ["/^(appearance|المظهر)/i", "/^(light|فاتح)/i", (s) => !s.dark]]) {
        if (!(await h.look(main(row)))) await nav("/owner/profile/settings");
        await tap(main(row), "settings row " + row); await h.sleep(800);
        await tap(dlg(choice), "choice " + choice); await settle();
        const shut = dlg("/^(close|إغلاق)$/i");
        if (await h.look(shut)) await tap(shut, "close");
        const word = choice.replace(/[^a-z]/gi, "").slice(0, -1);
        await check(id, "SETTING-" + word, test(await h.state()), "applied " + choice);
        const speaks = /^arab/i.test(word) ? "en" : /^engli/i.test(word) ? "ar" : null;
        await persisted(speaks ? [{ table: "profiles", query: me, patch: { language: speaks } }] : [], async () => {
          if (h.red && /^ligh/i.test(word)) await h.page().eval("document.documentElement.classList.add('dark')");
          const [kept] = await rows(session, "profiles", me + "&select=*");
          const saved = /^arab/i.test(word) ? kept.language === "ar" : /^engli/i.test(word) ? kept.language === "en" : true;
          await check(id, "SETTING-STAYS-" + word, test(await h.state()) && saved, "after a reload; profile language " + kept.language);
        });
      }
    },
    async J6() {
      const id = tag("J6");
      const session = await begin("omar");
      await nav("/owner/profile"); await nav("/owner/profile/get-help");
      const a = await h.type(byCss("#subject"), "Test request", "subject"); await h.hideKeyboard();
      const b = await h.type(byCss("#message"), "Please help with my pet", "message"); await h.hideKeyboard();
      await tap(main(T("connect_with_agent_button")), "Connect with Agent"); await settle();
      const tickets = await rows(session, "support_requests", "select=*");
      await check(id, "REQUEST-SENT", a.ok && b.ok && Array.isArray(tickets) && tickets.some((x) => x.subject === "Test request"), "tickets in the fake " + (tickets.length ?? JSON.stringify(tickets).slice(0, 100)));
      h.videoStop();
      await h.pickPhoto(main("/attach|picture|photo|image|صورة|إرفاق/i"), PHOTOS + "/cat-daffodils.jpg");
      h.videoStart(tag("J6"));
      await tap(main("/^(send|إرسال)/i"), "send the picture"); await h.sleep(4000);
      const picture = () => h.page().eval("[...document.querySelectorAll('main img')].some((i) => i.src.includes('/object/sign/') && i.naturalWidth > 100 && Math.abs(i.naturalWidth / i.naturalHeight - 1.5) < 0.03)");
      await check(id, "PICTURE-IN-THE-LIST", await picture(), "an image in the conversation");
      const ticket = tickets.find((x) => x.subject === "Test request");
      const sent = async () => (await rows(session, "support_messages", "request_id=eq." + ticket.id + "&select=*")).filter((m) => m.attachment_url).length;
      await persisted([{ table: "support_messages", query: "request_id=eq." + ticket.id }], async () => {
        await h.sleep(2000);
        const link = byText("/Test request/");
        if (await h.look(link)) { await tap(link, "the request in My Requests after the reload"); await settle(); await h.sleep(2000); }
        const said = await has("/Please help with my pet/"), shown = await picture(), kept = await sent();
        await check(id, "REQUEST-AND-PICTURE-AFTER-RELOAD", said && shown && kept > 0, "message on screen " + said + ", picture on screen " + shown + ", attachments in the fake " + kept);
      });
    },
    async J7() {
      const id = tag("J7");
      await begin("karim");
      await nav("/owner/profile"); await nav("/owner/profile/settings");
      const toConfirm = async () => {
        await tap(main(T("delete_account_label")), "Delete account"); await h.sleep(800);
        await tap(dlg(T("delete_account_continue")), "Continue"); await h.sleep(600);
        const code = dlg(T("delete_account_send_code"));
        if (await h.look(code)) { await tap(code, "Send code"); await h.sleep(1500); await h.type(byCss("#deleteCode"), "123456", "code"); }
        else await h.type(byCss("#deletePassword"), "Passw0rd!test", "password");
        await h.hideKeyboard();
        await tap(dlg(T("delete_account_verify")), "Confirm it's me"); await h.sleep(2000);
      };
      await toConfirm();
      await tap(dlg("/^(cancel|إلغاء)$/i"), "Cancel on the last step"); await settle();
      if (h.red) await signOutBehindItsBack();
      await h.reopen(); await settle();
      const kept = await h.state();
      await check(id, "CANCELLED-DELETION-LEAVES-THE-ACCOUNT", kept.session === 1 && kept.path === "/owner/profile/settings" && !h.gate.log.some((l) => /delete-my-account (200|409|500)/.test(l) && !/^OPTIONS/.test(l)), "after Cancel and a reload: session keys " + kept.session);
      if (h.red) { await begin("karim"); await nav("/owner/profile"); await nav("/owner/profile/settings"); }
      for (const [name, answer, key] of [["REFUSED", { status: 409, body: { ok: false, error: "deletion_blocked" } }, "delete_account_blocked"], ["UNFINISHED", { status: 500, body: { ok: false, error: "deletion_incomplete" } }, "delete_account_incomplete"], ["DELETED", { status: 200, body: { ok: true } }, null]]) {
        h.gate.deletion = !h.red ? answer : key ? { status: answer.status, body: { ok: false, error: "something_else" } } : { status: 500, body: { ok: false, error: "deletion_incomplete" } };
        if (!(await h.look(dlg(T("delete_account_button"))))) await toConfirm();
        await tap(dlg(T("delete_account_button")), "Delete my account"); await h.sleep(4000);
        if (key) await check(id, name + "-SHOWS-ITS-WORDS", await has(T(key).replace("/^", "/")), "words of " + key);
        else {
          const said = await toasts();
          await h.reopen(); await settle();
          const s = await h.state();
          await check(id, "DELETED-SIGNS-OUT", s.path === "/auth/login" && s.session === 0, "after a reload: session keys " + s.session + ", toast " + said);
        }
      }
    },
    async J8() {
      const id = tag("J8");
      await begin("omar");
      await nav("/owner/profile"); await nav("/owner/profile/settings");
      if (!h.red) await tap(main(T("log_out_button")), "Log Out");
      await h.sleep(3000);
      let s = await h.state();
      await check(id, "SIGNED-OUT", s.path === "/auth/login" && s.session === 0, "session keys " + s.session);
      const typed = h.red ? true : await signIn("omar");
      if (h.red) { await signOutBehindItsBack(); await h.reopen(); await settle(); }
      s = await h.state();
      await check(id, "SIGNED-IN-AGAIN", typed && s.session === 1 && s.path.startsWith("/owner"), "session keys " + s.session);
      if (h.red) await signOutBehindItsBack();
      await h.reopen(); await settle(); s = await h.state();
      await check(id, "STILL-SIGNED-IN-AFTER-RELOAD", s.session === 1 && s.path.startsWith("/owner"), "session keys " + s.session);
    },
    async SIGNUP() {
      const id = tag("SIGNUP"), email = "mariam." + Date.now() + "@example.invalid", first = "First!pass1", second = "Second!pass2";
      const letters = async () => (await (await fetch(h.proxyOrigin() + "/__mimic/mail", { signal: AbortSignal.timeout(8000) })).json()).filter((m) => m.to === email);
      const submit = byCss("form button[type=submit]");
      const says = (key) => has(T(key).replace("/^", "/"));
      const until = (path) => h.waitFor("the page " + path, async () => (await at()) === path, 20000).then(() => true, () => false);
      const enter = async (code) => { await h.type(byCss("input[autocomplete=one-time-code], input[data-input-otp]"), code, "the code"); await h.sleep(2500); };
      const login = async (password) => { await h.type(byCss("#email"), email, "email"); await h.type(byCss("#password"), password, "password"); await tap(submit, "Sign in"); await h.sleep(3500); };
      const logOut = async () => { await nav("/owner/profile"); await nav("/owner/profile/settings"); await tap(main(T("log_out_button")), "Log Out"); return until("/auth/login"); };
      const stored = () => h.page().eval("Object.keys(localStorage).join(',')");
      const own = () => h.page().eval("JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))))");

      await h.start({ lang, route: "/auth/login" });
      await h.page().send("Browser.resetPermissions");
      await tap(byCss("a[href='/auth/register']"), "Sign Up"); await until("/auth/register");
      await h.type(byCss("#firstName"), "Mariam", "first name"); await h.type(byCss("#lastName"), "Example", "last name");
      await tap(submit, "Continue");
      await h.type(byCss("#email"), "mariam@example", "email"); await tap(submit, "Continue with a wrong address");
      const nativeSays = await h.page().eval("document.querySelector('#email')?.validity.valid === false");
      await check(id, "WRONG-ADDRESS-STOPPED", ((await says("valid_email_required")) || nativeSays) && await h.look(byCss("#email")), "words shown " + await says("valid_email_required") + ", stopped by the browser " + nativeSays);
      await h.type(byCss("#email"), email, "email"); await tap(submit, "Continue");
      await h.type(byCss("#password"), first, "password"); await h.type(byCss("#confirmPassword"), "another!pass", "password again");
      const dead = () => h.page().eval("document.querySelector('form button[type=submit]').disabled");
      const waits = await dead();
      await tap(byCss("#terms"), "the terms");
      await check(id, "TERMS-ASKED", waits && !(await dead()), "Create Account closed before the tick " + waits + ", after it " + await dead());
      await tap(submit, "Create Account");
      await check(id, "TWO-PASSWORDS-DIFFER", await says("passwords_do_not_match") && (await letters()).length === 0, "no account asked for: mails " + (await letters()).length);
      await h.type(byCss("#confirmPassword"), first, "password again"); await tap(submit, "Create Account");
      const waiting = await until("/auth/confirm-email");
      await check(id, "CODE-SCREEN", waiting && (await letters()).length === 1 && (await h.state()).text.includes(email), "one code sent: " + (await letters()).length);

      const old = (await letters())[0].code;
      await enter(old === "111111" ? "222222" : "111111");
      await check(id, "WRONG-CODE-REFUSED", await says("otp_invalid_code") && !(await says("otp_expired")) && (await h.state()).session === 0, "says expired " + await says("otp_expired") + ", says invalid " + await says("otp_invalid_code"));
      await h.waitFor("the resend key", () => h.look(main("/^" + T("resend_code").slice(2, -2) + "/i")), 40000);
      await tap(main(T("resend_code")), "Resend code"); await h.sleep(1500);
      const codes = await letters();
      await check(id, "NEW-CODE-SENT", codes.length === 2 && await says("new_code_sent"), "codes sent " + codes.length);
      if (codes[1].code !== old) { await enter(old); await check(id, "OLD-CODE-REFUSED", (await h.state()).session === 0, "session keys " + (await h.state()).session); }
      await enter(h.red ? "000000" : codes[1].code);
      const inside = await until("/complete-profile");
      await check(id, "RIGHT-CODE-OPENS-THE-PROFILE", inside && (await h.state()).session === 1, "session keys " + (await h.state()).session);
      await settle();
      const session = await own();
      const [born] = await rows(session, "profiles", "id=eq." + session.user.id + "&select=*");
      const spoken = await h.state();
      const kept = spoken.dir === (lang === "ar" ? "rtl" : "ltr");
      await check(id, "LANGUAGE-KEPT", kept, "she registered in " + lang + "; the page is " + spoken.dir + ", her profile says " + born.language);
      if (!kept) { await api("PATCH", "profiles?id=eq." + session.user.id, { language: lang }); await h.reopen(); await settle(); }

      const name = (await h.look(byCss("#cp-first")))?.value;
      await check(id, "PROFILE-KNOWS-HER-NAME", name === "Mariam" && (await h.look(byCss("#cp-last")))?.value === "Example", "first name field '" + name + "'");
      await h.type(byCss("#cp-phone"), "+201005550123", "phone"); await tap(submit, "Continue");
      const home = await until("/owner"); await settle();
      const [saved] = await rows(session, "profiles", "id=eq." + session.user.id + "&select=*");
      await check(id, "PROFILE-SAVED", home && saved.phone === "+201005550123" && saved.first_name === "Mariam", "phone " + saved.phone);

      const step = (n) => h.waitFor("guide step " + n, async () => (await h.state()).text.includes(guide(n)), 15000).then(() => true, () => false);
      const guide = (n) => (lang === "ar" ? "الخطوة " + n + " من 4" : "Step " + n + " of 4");
      const walked = [];
      for (let n = 1; n <= 4; n++) { walked.push(await step(n)); await h.shot(id + "-guide-" + n); await tap(dlg(T(n < 4 ? "onboarding_next" : "onboarding_explore")), "guide key " + n); }
      await check(id, "GUIDE-FOUR-STEPS", walked.every(Boolean) && !(await h.state()).text.includes(guide(4)), "steps seen " + walked.join(","));
      const asked = await h.waitFor("the notifications question", () => says("enable_notifications_title"), 12000).then(() => true, () => false);
      await check(id, "NOTIFICATIONS-ASKED", asked, "asked after the guide " + asked);
      if (asked) await tap(dlg(T("not_now")), "Not now");
      await h.sleep(800);

      h.gate.seen = []; h.gate.mode = { delay: 0, status: 0 };
      const pet = await addPet(id, session, "Luna", PHOTOS + "/beagle-street-bicycle.jpg");
      const cut = await cutShown();
      await check(id, "FIRST-PET-CUT-OUT", cut && !!pet?.picture_url, "cut on the list " + cut + "; " + bytes());
      await idCard(id, pet);
      await nav("/owner"); await settle();
      const again = await h.state();
      await check(id, "GUIDE-AND-QUESTION-NOT-AGAIN", !again.text.includes(guide(1)) && !(await says("enable_notifications_title")) && again.text.includes("Luna"), "after two reloads, on Home");

      const out = await logOut();
      const left = await stored();
      await check(id, "LOG-OUT-CLEARS-THE-PHONE", out && (await h.state()).session === 0 && !left.includes(session.user.id), "keys left: " + left);
      await login("Wrong!pass9");
      await check(id, "WRONG-PASSWORD-REFUSED", await says("invalid_credentials") && (await h.state()).session === 0, "session keys " + (await h.state()).session);
      await login(h.red ? "Wrong!pass9" : first); await welcome(id); await settle();
      const back = await h.state();
      await check(id, "SIGNED-IN-AGAIN", back.path === "/owner" && back.session === 1 && back.text.includes("Luna") && !back.text.includes(guide(1)), "Luna on Home " + back.text.includes("Luna"));

      await logOut();
      await tap(byCss("a[href='/auth/forgot-password']"), "Forgot"); await until("/auth/forgot-password");
      await h.type(byCss("#email"), email, "email"); await tap(submit, "Send Reset Link"); await h.sleep(2000);
      const letter = (await letters()).filter((m) => m.kind === "recovery").at(-1);
      await check(id, "RESET-LINK-SENT", await says("reset_link_sent_success") && letter?.link.startsWith("https://user.aleefpal.com/auth/update-password?code="), "link goes to " + letter?.link.replace(/code=.*/, "code=..."));
      await h.page().goto(letter.link.replace("https://user.aleefpal.com", h.origin())); await h.sleep(1500); await settle();
      const open = await h.look(byCss("#newPassword"));
      await h.type(byCss("#newPassword"), second, "new password"); await h.type(byCss("#confirmNewPassword"), second, "new password again");
      await tap(submit, "Reset Password"); await h.sleep(1200);
      await check(id, "PASSWORD-CHANGED", !!open && await says("password_reset_success"), "form open " + !!open);
      await h.sleep(5000); await settle();
      const after = await at();
      await check(id, "RESET-LEADS-ON", after === "/owner" || after === "/auth/login", "three seconds later she is on " + after);
      if ((await h.state()).session) { await welcome(id); await logOut(); }
      await login(first);
      await check(id, "OLD-PASSWORD-DEAD", await says("invalid_credentials") && (await h.state()).session === 0, "session keys " + (await h.state()).session);
      await login(second); await welcome(id); await settle();
      await check(id, "NEW-PASSWORD-WORKS", (await h.state()).session === 1 && (await at()) === "/owner", "session keys " + (await h.state()).session);

      await nav("/owner/profile"); await nav("/owner/profile/settings");
      await tap(main(T("delete_account_label")), "Delete account"); await h.sleep(800);
      await tap(dlg(T("delete_account_continue")), "Continue"); await h.sleep(600);
      await h.type(byCss("#deletePassword"), h.red ? "Wrong!pass9" : second, "password");
      await tap(dlg(T("delete_account_verify")), "Confirm it's me"); await h.sleep(2000);
      await tap(dlg(T("delete_account_button")), "Delete my account"); await h.sleep(4000);
      const [person, pets] = [await rows(session, "profiles", "id=eq." + session.user.id + "&select=id"), await rows(session, "pets", "owner_id=eq." + session.user.id + "&select=id")];
      const empty = await stored(), gone = await h.state();
      await check(id, "ERASED-EVERYWHERE", gone.path === "/auth/login" && gone.session === 0 && person.length === 0 && pets.length === 0 && !empty.includes(session.user.id), "profile rows " + person.length + ", pets " + pets.length + ", keys left on the phone: " + empty);
      await login(second);
      await check(id, "ERASED-ACCOUNT-CANNOT-SIGN-IN", await says("invalid_credentials") && (await h.state()).session === 0, "session keys " + (await h.state()).session);
    },
    async REAL() {
      const id = tag("REAL");
      const session = await h.start({ lang, persona: "qa", route: "/owner" });
      await welcome(id);
      const asked = () => h.page().eval("(window.__cut || []).join(' | ')");
      const photos = lang === "ar" ? [["Mishka", "/cat-daffodils.jpg"], ["Salon", "/no-animal-living-room.jpg"]] : [["Biscuit", "/beagle-street-bicycle.jpg"], ["Koko", "/macaw-perch.jpg"], ["Salon", "/no-animal-living-room.jpg"]];
      for (const [name, file] of photos) {
        const animal = !file.includes("no-animal");
        await nav("/owner");
        const row = await addPet(id, session, name, PHOTOS + file);
        const card = "[...document.querySelectorAll(\"a[href='/owner/pets/" + row.id + "']\")].some((a) => (a.closest('li,article,div') ?? a).querySelector(" + JSON.stringify(CUT) + "))";
        const cut = await h.page().waitFor(card, animal ? 45000 : 15000).then(() => true, () => false);
        const said = await asked();
        const [record] = await rows(session, "pet_cutouts", "pet_id=eq." + row.id + "&select=meta");
        await check(id, (animal ? "CUT-" : "PLAIN-") + name, cut === animal && !!record, "cut on the list " + cut + "; the record says " + JSON.stringify(record?.meta ?? null).replace(/https?:[^"]*/g, "URL").slice(0, 260) + "; app says " + said);
        await h.reopen(); await settle();
        await nav("/owner"); await nav("/owner/pets/" + row.id); await h.sleep(2500);
        await check(id, "PROFILE-" + name, (await cutShown()) === animal, "in her profile");
      }
      await nav("/owner"); await h.sleep(2000);
      await h.shot(id + "-home");
    },
    async N10() {
      const id = tag("N10");
      const session = await begin("karim");
      h.gate.mode = { delay: 0, status: 0 };
      const onProfile = async (petId) => { await nav("/owner"); await nav("/owner/pets/" + petId); await h.sleep(1500); };
      const look = () => h.page().eval("JSON.stringify({ cut: !!document.querySelector(" + JSON.stringify(CUT) + "), framed: !!document.querySelector('.ds-petcut__photo') })").then(JSON.parse);
      for (const [name, file] of [["Rocco", PHOTOS + "/chow-street.jpg"], ["Bigsize", PHOTOS + "/beagle-street-bicycle.jpg"], ["Webby", PHOTOS + "/macaw-perch.jpg"]].slice(0, process.env.LANE_SHORT ? 1 : 3)) {
        await nav("/owner"); h.gate.seen = [];
        const t0 = Date.now();
        h.gate.mode = { delay: 0, status: h.red ? 500 : 0 };
        await addPet(id, session, name, file);
        await h.reopen(); await nav("/owner"); await nav("/owner/pets"); await settle();
        const cut = await cutShown();
        const recorded = h.gate.seen.some((x) => x.what.startsWith("record "));
        await check(id, "CUT-" + name, cut && recorded, "app says " + await h.page().eval("JSON.stringify((window.__cut || []).slice(-3))") + "; after a reload: cut on screen " + cut + ", cut recorded in the backend " + recorded + "; " + Math.round((Date.now() - t0) / 1000) + " s; " + bytes());
      }
      let n = 0;
      for (const [name, mode] of [["SERVICE-ERROR", { status: 500, delay: 0 }], ["SERVICE-SLOW", { status: 0, delay: 45000 }], ["NO-ANIMAL", { status: 0, delay: 0 }]].filter(([n]) => !process.env.LANE_SHORT || n === "SERVICE-SLOW")) {
        h.gate.mode = { ...(h.red ? { delay: 0, status: 0 } : mode), empty: name === "NO-ANIMAL" && !h.red ? fs.readFileSync(path.join(HERE, "..", "photos", "empty.png")) : undefined };
        await nav("/owner"); h.gate.seen = [];
        const pet = "Refuse" + "abc"[n++];
        const row = await addPet(id, session, pet, name === "NO-ANIMAL" && !h.red ? PHOTOS + "/no-animal-living-room.jpg" : PHOTOS + "/beagle-street-bicycle.jpg");
        await h.sleep(name === "SERVICE-SLOW" ? 5000 : 7000);
        await h.page().eval("window.__why = []; addEventListener('pet-cutout:report', (e) => window.__why.push(e.detail.replace(/[0-9a-f-]{36}/g, 'ID').slice(0, 200))); 1");
        await onProfile(row.id);
        const v = await look();
        const why = await h.page().eval("(async () => { const imgs = [...document.querySelectorAll('.ds-petcut, .ds-petpocket img')].map((x) => x.className + ':' + (x.naturalWidth ?? '')); return JSON.stringify({ said: window.__why, shown: imgs.slice(0, 6) }); })()");
        const picture = row.picture_url ? await fetch(h.proxyOrigin() + new URL(row.picture_url, h.proxyOrigin()).pathname, { headers: { authorization: "Bearer " + session.access_token }, signal: AbortSignal.timeout(8000) }).then(async (r) => r.status + " " + r.headers.get("content-type") + " " + (await r.arrayBuffer()).byteLength).catch((e) => e.message) : "no picture_url";
        console.log("RAW " + String(row.picture_url).replace(/[0-9a-f-]{36}/g, "ID"));
        console.log("WHY " + name + " picture " + (row.picture_url || "none").replace(/[0-9a-f-]{36}/g, "ID") + " -> " + picture + " | " + why);
        await check(id, name + "-PHOTO-KEPT", row && !v.cut && v.framed, "cut " + v.cut + ", framed " + v.framed + "; " + bytes());
        if (name === "SERVICE-SLOW") { await h.sleep(46000); h.gate.mode = { ...h.gate.mode, delay: 0 }; h.gate.seen = []; h.gate.trace = []; await h.reopen(); await onProfile(row.id); await h.sleep(30000); const calls = () => h.gate.seen.map((x) => x.what).join(", "); const first = await h.page().eval("!!document.querySelector(" + JSON.stringify(CUT) + ")"); console.log("SLOW after the reload, first visit: cut " + first + "; calls since the reload: " + (calls() || "none")); await nav("/owner"); await onProfile(row.id); const again = await cutShown(); console.log("SLOW second visit: cut " + again + "; calls since the reload: " + (calls() || "none")); for (const line of h.gate.trace ?? []) console.log("SLOW file " + line); for (const line of (await h.console?.()) ?? []) console.log("SLOW app " + line); await check(id, "SLOW-CUT-NEXT-VISIT", again && calls().includes("mask asked"), "first visit after the reload cut " + first + ", second visit cut " + again + "; calls since the reload: " + (calls() || "none")); }
      }
    },
  };
  return Object.fromEntries(Object.entries(journeysById).map(([key, run]) => [key, async () => {
    h.journey = key;
    try {
      await run();
      h.record(tag(key), "JOURNEY", !h.failed(tag(key)), "reached the end");
    } finally { h.videoStop(); }
  }]));
}
