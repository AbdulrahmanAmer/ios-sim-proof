import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { makeContext, FlowAbort } from "../../suite/flows/kit.mjs";
import { seedScript, storageKey } from "../../suite/login.mjs";

export const APP_SRC = "D:/dev/aleefpal/code/clinic-int/aleef-clinic/src";
export const PASSWORD = "Dummy-Pass-1";
export const NEW_PASSWORD = "Mishmish-2";
export const CLINIC = "c1111111-1111-4111-8111-111111111111";
export const SECOND_CLINIC = "c2222222-2222-4222-8222-222222222222";
export const SIGNER = { email: "sami.signer@example.invalid", draft: "d1000000-0000-4000-8000-000000000001", token: "b".repeat(64), branch: "d1000000-0000-4000-8000-0000000000cc", address: "3 Example St, Giza" };
export const INVITED = { email: "ines.invited@example.invalid", invite: "d2000000-0000-4000-8000-000000000001" };
export const PROPOSAL = { open: "a".repeat(64), oneShot: "1".repeat(64), withIntake: "c".repeat(64), expired: "e".repeat(64), revoked: "f".repeat(64) };
export const TAKEN_PHONE = "0225550102";
export const FREE_PHONE = "01012345678";
export const MAP_PIN = "https://www.google.com/maps?q=29.98,31.13";
export const WAYS = ["normal", "refused", "no-answer", "reload", "back-forward", "second-tab", "offline", "arabic", "390", "1440"];
export const BY_RUNNER = { arabic: "every flow of the step under --lang ar", "390": "every flow of the step under --width 390", "1440": "every flow of the step under --width 1440" };

export const flatten = (node, prefix = "") => Object.fromEntries(Object.entries(node).flatMap(([key, value]) => value && typeof value === "object" ? Object.entries(flatten(value, prefix + key + ".")) : [[prefix + key, value]]));
export const loadClinicLocale = (lang, src = APP_SRC) => flatten(JSON.parse(fs.readFileSync(src + "/locales/" + lang + "/common.json", "utf8")));
export const uniqueEmail = (name) => name + "." + randomUUID().slice(0, 8) + "@example.invalid";

export function makeApi(base) {
  const send = async (path, { method = "POST", body, headers = {}, redirect = "follow" } = {}) => {
    const raw = typeof body === "string" || Buffer.isBuffer(body);
    const response = await fetch(base + path, { method, redirect, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: response.status, body: json, headers: response.headers };
  };
  const good = async (path, options) => {
    const answer = await send(path, options);
    if (answer.status >= 400 || answer.body?.success === false) throw new FlowAbort("setup " + path + ": " + answer.status + " " + JSON.stringify(answer.body).slice(0, 200));
    return answer;
  };
  const rpc = async (name, args = {}) => (await good("/rest/v1/rpc/" + name, { body: args })).body;
  const review = (draft, action, extra = {}) => good("/functions/v1/clinic-agreement-review", { body: { draft_id: draft, action, ...extra } });
  const mail = async (to, kind) => (await send("/__dev/mail", { method: "GET" })).body.filter((m) => m.to === to && m.kind === kind);
  const hq = async (body) => (await good("/__dev/hq", { body })).body;
  const switchTo = async (persona) => (await good("/__dev/switch", { body: { id: persona } })).body.session;
  const refuseWith = (spec) => good("/__dev/refuse", { body: spec });
  const signUp = async (email, redirectTo) => good("/auth/v1/signup?redirect_to=" + encodeURIComponent(redirectTo), { body: { email, password: PASSWORD, data: { full_name: "Mishmish Owner", first_name: "Mishmish", last_name: "Owner", phone: FREE_PHONE, signup_type: "clinic" } } });

  const createAccount = async (email, redirectTo = "http://127.0.0.1:1/auth/signin") => {
    await signUp(email, redirectTo);
    const link = (await mail(email, "signup")).at(-1);
    const hop = await send(link.path, { method: "GET", redirect: "manual" });
    const code = new URL(hop.headers.get("location")).searchParams.get("code");
    return (await good("/auth/v1/token?grant_type=pkce", { body: { auth_code: code, code_verifier: "walk" } })).body;
  };

  const signOwnAgreement = async (email, clinicName) => {
    const draft = randomUUID();
    const branch = randomUUID();
    await rpc("aleef_save_clinic_agreement_draft", {
      p_draft_id: draft, p_language: "en", p_channel: "clinic_self_service",
      p_clinic_details: { registration_clinic_name: clinicName, registration_email: email, clinic_decision_maker_name: "Mishmish Owner", clinic_address: "9 Example St, Dokki", covered_branches: "Main", covered_branch_entries: [{ id: branch, name: "Main" }], excluded_branches: "" },
      p_annex_a: { discounts: [{ service_key: "consultations", service_label: "Consultations", minimum_pct: 10, included: [], excluded: [] }], branch_discount_overrides: [] },
    });
    const opened = await review(draft, "open_own_review");
    const accepted = await review(draft, "accept_review", { review_sha256: opened.headers.get("x-review-sha256"), accepted: true });
    return { draft, packet: accepted.body.packet_id };
  };

  const signerSigns = async ({ draft, token } = SIGNER) => {
    await switchTo("signer");
    const opened = await review(draft, "open_signing_review", { link_token: token });
    await review(draft, "accept_review", { link_token: token, review_sha256: opened.headers.get("x-review-sha256"), accepted: true });
  };

  const signerStoresLogo = async ({ draft, token } = SIGNER) => {
    const scope = { p_draft_id: draft, p_token: token, p_invited: true };
    const { path } = await rpc("aleef_commercial_branding", { ...scope, p_action: "prepare", p_mime: "image/png" });
    await good("/storage/v1/object/clinic-onboarding-branding/" + path, { body: Buffer.from("walk-logo"), headers: { "content-type": "image/png" } });
    await rpc("aleef_commercial_branding", { ...scope, p_action: "finalize", p_mime: "image/png", p_path: path });
    return path;
  };

  const signerOperations = () => ({ phone: FREE_PHONE, branches: { [SIGNER.branch]: { address: SIGNER.address, governorate: "Giza", phone: FREE_PHONE, working_days: "Sat, Sun", working_hours: "Sat 12:00-00:00, Sun 12:00-00:00", location_url: MAP_PIN } } });

  const signerRegisters = async () => {
    await signerSigns();
    await signerStoresLogo();
    return rpc("aleef_submit_commercial_onboarding", { p_draft_id: SIGNER.draft, p_operations: signerOperations() });
  };

  const submitProposal = async (token, details = {}) => rpc("aleef_submit_clinic_commercial_proposal", {
    p_token: token, p_version: 1, p_discounts: {},
    p_details: { clinic_decision_maker_name: "Sami Signer", registration_email: SIGNER.email, branch_name: "Mishmish Proposal Clinic", clinic_address: "4 Example St, Giza", phone: "", ...details },
  });

  return { send, good, rpc, review, mail, hq, switchTo, refuseWith, signUp, createAccount, signOwnAgreement, signerSigns, signerStoresLogo, signerOperations, signerRegisters, submitProposal };
}

export function flow({ step, name, way = "normal", persona = null, limitSec = 120, expectFail, ownLanguage = false, run }) {
  return {
    id: "K20-" + step + "-" + name, step, way, lane: "c6", persona, tiers: ["T0", "T1", "flows", ...(name === "normal" ? ["normal"] : [])], limitSec, expectFail,
    run: (official) => walk(official, { step, name, persona, ownLanguage, run }),
  };
}

async function walk(official, def) {
  const checks = [];
  const record = (id, ok, detail) => {
    if (checks.some((check) => check.id === id)) throw new FlowAbort("the check id '" + id + "' is used twice");
    checks.push({ id, ok, detail });
  };
  const { page, lang, origin, proxy, supabaseUrl } = official;
  const api = makeApi(proxy);
  await api.send("/__dev/reset", { body: {} });
  const langInit = "try { localStorage.setItem('i18nextLng', " + JSON.stringify(lang) + "); } catch (e) {}";
  await page.init(langInit);
  if (def.persona && lang === "ar") {
    const session = await api.switchTo(def.persona);
    await api.send("/rest/v1/profiles?id=eq." + session.user.id, { method: "PATCH", body: { language: "ar" } });
  }
  const locale = loadClinicLocale(lang);
  const c = makeContext({ official, supabaseUrl, root: "", locale, recordCheck: record, generic: async () => {}, applyMutation: async () => {} });
  Object.assign(c, { api, origin, w: (en, ar) => lang === "ar" ? ar : en });

  const readLog = async () => (await api.send("/__log", { method: "GET" })).body;
  const readFired = async () => (await api.send("/__dev/fault", { method: "GET" })).body.fired;
  let logMark = 0;
  let firedMark = 0;
  c.mark = async () => { logMark = (await readLog()).length; firedMark = (await readFired()).length; };
  c.asked = async (needle) => (await readLog()).slice(logMark).filter((line) => line.includes(needle)).length + (await readFired()).slice(firedMark).filter((hit) => hit.url.includes(needle)).length;
  await c.mark();

  c.sleepUntil = async (test, ms = 8000) => {
    const end = Date.now() + ms;
    for (;;) {
      if (await test()) return true;
      if (Date.now() > end) return false;
      await c.sleep(250);
    }
  };
  c.signInAs = async (session, extra = {}) => {
    await page.clearInit();
    await page.init(langInit);
    const entries = { [storageKey(supabaseUrl)]: JSON.stringify(session), ...extra };
    await page.init("try { if (!localStorage.getItem('walk-seeded')) { for (const [k, v] of Object.entries(" + JSON.stringify(entries) + ")) localStorage.setItem(k, v); localStorage.setItem('walk-seeded', '1'); } } catch (e) {}");
  };
  c.keepSession = async () => { await page.clearInit(); await page.init(langInit); };
  c.persona = async (id) => { await page.clearInit(); await page.init(langInit); await page.init(seedScript(supabaseUrl, await api.switchTo(id))); };
  c.reload = async () => { await page.send("Page.reload"); await c.sleep(800); await c.settle(12000); };
  c.history = async (move) => { await page.eval("history." + move + "()"); await c.sleep(600); await c.settle(8000); };
  c.offline = async (offline) => {
    await page.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  };
  c.stored = () => page.eval("Object.keys(localStorage).concat(Object.keys(sessionStorage))");
  c.click = (css) => page.click(css);
  c.exists = (css) => page.eval("!!document.querySelector(" + JSON.stringify(css) + ")");
  c.enabled = (label) => page.eval("[...document.querySelectorAll('button')].some((b) => !b.disabled && b.innerText.includes(" + JSON.stringify(label) + "))");
  c.hasField = (label) => page.eval("[...document.querySelectorAll('label')].some((l) => l.innerText.includes(" + JSON.stringify(label) + ") && (l.control || l.querySelector('input, select, textarea')))");
  c.openTab = (url) => openTab(c, url);
  c.signInForm = async (email, password = PASSWORD) => {
    await c.fill("clinic-login-identifier", email);
    await c.fill("password", password);
    await c.click("form button[type=submit]");
  };

  try {
    await def.run(c);
  } catch (error) {
    record("ABORT", false, (error instanceof FlowAbort ? "" : (error?.name ?? "Error") + ": ") + String(error?.message ?? error).slice(0, 300));
  }
  await c.offline(false).catch(() => {});
  const layout = await page.eval("({ over: document.documentElement.scrollWidth - window.innerWidth, rtl: getComputedStyle(document.body).direction === 'rtl' || !!document.querySelector('[dir=rtl]'), length: document.body.innerText.trim().length })").catch((error) => ({ error: String(error) }));
  record("layout-fits", !layout.error && layout.over <= 1, "the page is wider than the window by " + layout.over + " px " + (layout.error ?? ""));
  record("layout-not-blank", !layout.error && layout.length > 0, "the page is blank " + (layout.error ?? ""));
  if (lang === "ar" && !def.ownLanguage) record("layout-rtl", !!layout.rtl, "Arabic run and nothing is right-to-left");
  return checks;
}

async function openTab(c, url) {
  await c.page.eval("(() => { document.getElementById('walk-tab')?.remove(); const f = document.createElement('iframe'); f.id = 'walk-tab'; f.style.cssText = 'position:fixed;left:-10000px;top:0;width:390px;height:800px'; f.src = " + JSON.stringify(url) + "; document.documentElement.appendChild(f); })()");
  const tabWindow = "document.getElementById('walk-tab')?.contentWindow";
  const read = "(" + tabWindow + "?.document.body?.innerText ?? '')";
  if (!(await c.waitFor(read + ".trim().length > 0", 15000))) throw new FlowAbort("second tab: nothing rendered in it (" + url + ")");
  return {
    waitText: (text, ms = 15000) => c.waitFor(read + ".includes(" + JSON.stringify(text) + ")", ms),
    text: () => c.page.eval(read),
    reload: async () => { await c.page.eval(tabWindow + ".location.reload()"); await c.sleep(1500); },
    close: () => c.page.eval("document.getElementById('walk-tab')?.remove()"),
  };
}

export function otherWays(spec) {
  const { step, expectFail = {}, persona = null, reach, act, request, done, point, kept, tab, leftOut = {}, ownLanguage = false, loadAsks = false } = spec;
  const make = (way, run, limitSec) => flow({ step, name: way, way, persona, ownLanguage, limitSec,  run });
  const flows = [
    make("no-answer", async (c) => {
      await reach(c);
      await c.fault({ match: request, timeout: true, times: 1 });
      await c.mark();
      await act(c);
      c.check("asked", await c.sleepUntil(async () => (await c.asked(request)) > 0), "the server was never asked " + request);
      await c.sleep(6000);
      c.check("no-false-success", !(await done(c)), "success is shown though the server never answered");
      const text = await c.text();
      c.check("still-says-something", text.length > 20, "the screen after 6 s without an answer is empty: " + text);
    }, 120),
    make("offline", async (c) => {
      await reach(c);
      await c.offline(true);
      await act(c);
      await c.sleep(2500);
      c.check("no-false-success", !(await done(c)), "success is shown without internet");
      c.check("still-there", await c.hasText(point(c)), "without internet the step is gone: " + (await c.text()).slice(0, 200));
      await c.offline(false);
      await c.sleep(1000);
      await act(c);
      c.check("works-after", await c.sleepUntil(() => done(c), 15000), "after the internet is back the same action does not finish: " + (await c.text()).slice(0, 200));
    }, 120),
    make("reload", async (c) => {
      await reach(c);
      await c.mark();
      await c.reload();
      if (kept) {
        const result = await kept(c);
        c.check("kept-after-reload", result.ok, result.detail);
      } else c.check("there-after-reload", await c.waitText(point(c)), "after a reload: " + (await c.text()).slice(0, 200));
      c.check("nothing-sent-by-reload", loadAsks || (await c.asked(request)) === 0, "a reload alone asked " + request);
    }, 120),
    make("back-forward", async (c) => {
      await c.open("/auth/forgot-password");
      await reach(c);
      await c.mark();
      await c.history("back");
      await c.history("forward");
      c.check("usable-after", await c.sleepUntil(async () => (await c.text()).length > 20), "after back and forward the screen is empty");
      c.check("nothing-sent-by-history", loadAsks || (await c.asked(request)) === 0, "back and forward alone asked " + request);
    }, 120),
  ];
  if (tab) flows.push(make("second-tab", async (c) => {
    await reach(c);
    const second = await c.openTab(await c.page.eval("location.href"));
    c.check("second-loads", await second.waitText(point(c)), "the second tab shows: " + (await second.text()).slice(0, 200));
    await act(c);
    c.check("first-done", await c.sleepUntil(() => done(c), 15000), "the first tab did not finish: " + (await c.text()).slice(0, 200));
    await second.reload();
    c.check("second-after", await second.waitText(tab(c)), "after the first tab finished, the reloaded second tab shows: " + (await second.text()).slice(0, 200));
    await second.close();
  }, 120));
  const missing = { ...(tab ? {} : { "second-tab": leftOut["second-tab"] ?? "" }) };
  return { flows: flows.filter((f) => !(f.way in leftOut)), leftOut: { ...missing, ...leftOut } };
}
