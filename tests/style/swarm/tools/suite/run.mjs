#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ALL, heading, absent, shows, near, g8, g9, themeApplied } from "./assert.mjs";
import { startStatic, startUpstream, startFaultProxy } from "./fake.mjs";
import { sessionFor, setProfileLanguage, seedScript, signedOutScript } from "./login.mjs";
import { machineState, settleVerdict, MIN_FREE_MB, MAX_CPU_BUSY_PERCENT } from "./machine.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const die = (m) => { console.error("suite: " + m); process.exit(2); };
const SETTLE_LIMIT_SEC = 20;
const cfg = JSON.parse(fs.readFileSync(opt("--app") ?? die("--app <suite config> is required"), "utf8"));
const baseUrl = opt("--base-url");
const dist = opt("--dist") ?? (baseUrl ? null : die("--dist <built bundle> is required (or --base-url)"));
const driverName = opt("--driver", "cdp");
if (!/^[a-z]+$/.test(driverName)) die("--driver is a name of a file in drivers/");
const driver = await import("./drivers/" + driverName + ".mjs");
const fakePort = opt("--fake-port");
if (fakePort && !/^\d+$/.test(fakePort)) die("--fake-port is a port number");
const builtFor = opt("--supabase-url") ?? (fakePort ? "http://127.0.0.1:" + fakePort : undefined);
const wdUrl = opt("--wd-url");
let wdCaps = {};
if (opt("--wd-caps")) { try { wdCaps = JSON.parse(opt("--wd-caps")); } catch (e) { die("--wd-caps is not JSON: " + e.message); } }
const inApp = Boolean(wdCaps["appium:app"]);
const leg = opt("--tag-lane") ?? null;
const theme = opt("--theme") ?? null;
if (theme && theme !== "dark" && theme !== "light") die("--theme is dark or light");
const themeInit = theme ? "try { localStorage.setItem(" + JSON.stringify(cfg.themeKey ?? "theme") + ", " + JSON.stringify(theme) + "); } catch (e) {}" : null;
const themeCheck = (page) => themeApplied(page, { theme, themeClass: cfg.themeClass });
if (driverName !== "cdp" && !builtFor) die("the " + driverName + " driver cannot re-route a request: the bundle must be built for the fake. Pass --fake-port <n> (or --supabase-url with --proxy-port)");
if (driverName === "webdriver" && !wdUrl) die("--driver webdriver needs --wd-url <the WebDriver server>");
const root = path.resolve(opt("--root", "."));
const port = Number(opt("--port", "9561"));
const tier = opt("--tier", "smoke"), only = opt("--only"), lang = opt("--lang", "en"), width = Number(opt("--width", "390"));
const machineLimits = { minFreeMb: Number(opt("--min-free-mb", String(MIN_FREE_MB))), maxCpuBusyPercent: Number(opt("--max-cpu-percent", String(MAX_CPU_BUSY_PERCENT))) };
const run = new Date().toISOString().replace(/[:.]/g, "-");
const out = path.resolve(opt("--out", path.join("D:/Temp/aleef-suite", run)));
const readValue = (v) => { if (typeof v === "string") return v; const m = fs.readFileSync(path.join(root, v.file), "utf8").match(new RegExp(v.regex)); if (!m) die("value not found in " + v.file); return m[1]; };
const supabaseUrl = builtFor ?? readValue(cfg.supabaseUrl);
if (builtFor && dist) {
  let real = null;
  try { const v = cfg.supabaseUrl; real = typeof v === "string" ? v : fs.readFileSync(path.join(root, v.file), "utf8").match(new RegExp(v.regex))?.[1] ?? null; } catch {}
  const host = real ? new URL(real).host : null;
  if (host && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|html|json|css)$/.test(e.name) ? [path.join(d, e.name)] : []);
    const hit = walk(path.resolve(dist)).find((f) => fs.readFileSync(f, "utf8").includes(host));
    if (hit) die("the bundle in " + dist + " still names the real project (" + path.relative(path.resolve(dist), hit) + "): it was not built for the fake, and nothing would re-route it. Build the e2e bundle for " + builtFor + " first");
  }
}
const flowsAll = cfg.flows ? (await import(pathToFileURL(path.resolve(path.dirname(opt("--app")), cfg.flows)).href)).flows : [];
const flows = flowsAll.filter((f) => (f.tiers ?? ["T0", "T1"]).includes(tier) && (!only || f.id === only));
const rows = cfg.routes.filter((r) => (r.tiers ?? ["smoke", "T0", "T1"]).includes(tier) && (!only || r.path === only || r.name === only));
if ((tier === "T0" || tier === "T1") && !only && !flows.length) die("tier " + tier + " is the routes AND the flows, and " + opt("--app") + " loads no flow for it (its \"flows\" key). A run without them is not " + tier + ": name the flows module in the config, or run a subset with --only");
const tagShape = (where, ef) => { for (const [id, t] of Object.entries(ef ?? {})) if (!t || typeof t !== "object" || !t.match || !t.match.length || !t.why) die("expectFail of " + where + " for " + id + " must be { \"match\": \"<text of the red seen>\", \"why\": \"<reason>\" }"); };
for (const r of rows) tagShape(r.path + " (" + (r.persona ?? "signed out") + ")", r.expectFail);
for (const f of flows) tagShape("flow " + f.id, f.expectFail);
const matches = (t) => (Array.isArray(t.match) ? t.match : [t.match]);
const covered = (t, c) => (c.items?.length ? c.items : [String(c.detail ?? "")]).every((x) => matches(t).some((m) => String(x).includes(m)));
const tagOf = (ef, c) => { const t = (ef ?? {})[c.id]; return t && (!t.lang || t.lang === lang) ? t : null; };
const tagFor = (ef, c) => { const t = tagOf(ef, c); if (!t) return null; return c.ok || covered(t, c) ? t.why : null; };
const untaggedNote = (ef, c) => { const t = tagOf(ef, c); return t && !c.ok && !covered(t, c) ? " [tagged only for '" + matches(t).join("' / '") + "': something else is red here too]" : ""; };
const localeKeysFile = opt("--locale-keys") ?? (cfg.localeKeys ? path.resolve(path.dirname(opt("--app")), cfg.localeKeys) : null);
const localeKeys = localeKeysFile ? JSON.parse(fs.readFileSync(localeKeysFile, "utf8")).keys : [];
if (!rows.length && !flows.length) die("no route of " + opt("--app") + " is in tier " + tier + (only ? " with path " + only : ""));
fs.mkdirSync(path.join(out, "jobs"), { recursive: true });

const started = []; const results = []; let fatal = null; let allowOrigins = [];
const stopAll = async () => { for (const s of started.reverse()) { try { await s.close(); } catch {} } };
const alive = (pid) => { const r = spawnSync("tasklist", ["/FI", "PID eq " + pid, "/NH"], { encoding: "utf8", timeout: 15000 }); return new RegExp("\\b" + pid + "\\b").test(r.stdout || ""); };
const timer = setTimeout(async () => { console.error("suite: the whole run passed its limit; stopping"); await stopAll(); process.exit(3); }, Number(opt("--limit-min", "20")) * 60000);
let browser, upstream;
try {
  upstream = await startUpstream({ cmd: cfg.fake.cmd, port: 21000 + port, health: cfg.fake.health }); started.push(upstream);
  const proxy = await startFaultProxy({ port: Number(opt("--proxy-port") ?? fakePort ?? 22000 + port), upstream: upstream.origin }); started.push(proxy);
  if (builtFor && new URL(builtFor).origin !== proxy.origin) die("--supabase-url " + builtFor + " is not where the fault proxy listens (" + proxy.origin + "): pass the matching --proxy-port");
  let site;
  if (baseUrl) site = { origin: new URL(baseUrl).origin };
  else { site = await startStatic({ dir: dist, port: Number(opt("--site-port") ?? 20000 + port) }); started.push(site); }
  let attached = null;
  if (opt("--attach")) { attached = await driver.attach(opt("--attach")); started.push({ close: () => attached.close() }); }
  else { browser = await driver.launch({ port, profileDir: path.join(out, "profile"), width, height: 844, url: wdUrl, caps: wdCaps, inApp }); started.push(browser); }
  const openPage = async () => { if (!attached) return browser.open(); await attached.clearInit?.(); return attached; };
  const closePage = async (page) => { if (!attached) await page.close().catch(() => {}); };
  const reroute = async (page) => { if (!builtFor) await page.reroute(new URL(supabaseUrl).origin, proxy.origin); };
  const setFault = (spec) => fetch(proxy.origin + "/__dev/fault", { method: "POST", body: JSON.stringify(spec), signal: AbortSignal.timeout(5000) });
  const clearFaults = () => fetch(proxy.origin + "/__dev/fault", { method: "DELETE", signal: AbortSignal.timeout(5000) });
  const injected = [];
  if (opt("--fault")) { const [match, status] = opt("--fault").split("="); injected.push(match); await setFault({ match, status: Number(status || 500), times: 99 }); }
  allowOrigins = [site.origin, proxy.origin, new URL(supabaseUrl).origin, ...(cfg.allowOrigins ?? []).map((o) => o.origin)];
  for (const r of rows) {
    const page = await openPage();
    const personaId = argv.includes("--signed-out") ? null : (r.persona ?? null);
    const label = r.name ?? r.path;
    const key = [label, personaId ?? "signed-out", lang, width, ...(theme ? [theme] : [])].join(" | ");
    try {
      if (!attached) await page.viewport(width, 844);
      if (driverName === "cdp") await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "local_storage,indexeddb,cache_storage,service_workers" });
      await reroute(page);
      const persona = personaId;
      if (persona) { const session = await sessionFor(proxy.origin, persona); await setProfileLanguage((upstream ?? proxy).origin, session, lang); await page.init(seedScript(supabaseUrl, session)); }
      else await page.init(signedOutScript(supabaseUrl));
      if (cfg.langKey) await page.init("try { localStorage.setItem(" + JSON.stringify(cfg.langKey) + ", " + JSON.stringify(lang) + "); } catch (e) {}");
      if (themeInit) await page.init(themeInit);
      if (r.fault) await setFault({ match: r.fault.match, status: r.fault.status ?? 500, times: 99 });
      const firedBefore = (await (await fetch(proxy.origin + "/__dev/fault", { signal: AbortSignal.timeout(5000) })).json()).fired.length;
      await page.goto(site.origin + r.path);
      const quiet = await page.settle(SETTLE_LIMIT_SEC * 1000, 700, cfg.ready ?? null);
      const where = await page.eval("({ path: location.pathname, text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 90) })");
      const checks = [];
      if (!quiet) checks.push(settleVerdict({ settled: false, limitSec: SETTLE_LIMIT_SEC, readyRule: cfg.ready ?? null, state: await machineState(), limits: machineLimits }));
      if (r.lands && where.path !== r.lands) checks.push({ id: "LANDS", ok: false, detail: "ended on " + where.path + ", wanted " + r.lands });
      else if (r.lands) checks.push({ id: "LANDS", ok: true, detail: "" });
      const fired = (await (await fetch(proxy.origin + "/__dev/fault", { signal: AbortSignal.timeout(5000) })).json()).fired.length - firedBefore;
      const tri = await g8(page, { fired, errorSelector: cfg.errorSelector, emptyTexts: Array.isArray(r.empty) ? r.empty : (r.empty?.[lang] ?? r.empty?.en ?? []) });
      if (tri) checks.push(tri);
      if (r.fault && !fired) checks.push({ id: "FAULT", ok: false, detail: "this row fails the read '" + r.fault.match + "' on purpose and no request of the screen matched it: nothing was tested" });
      for (const fn of Object.values(ALL)) checks.push(await fn(page, { lang, width, keys: localeKeys, allowConsole: (cfg.allowConsole ?? []).map((a) => a.text), allowOrigins, faulted: !!r.fault, injectedFaults: r.fault ? [...injected, r.fault.match] : injected }));
      if (r.heading || r.oneHeading) checks.push(await heading(page, r.heading ? (r.heading[lang] ?? r.heading.en) : null));
      if (r.shows) checks.push(await shows(page, Array.isArray(r.shows) ? r.shows : (r.shows[lang] ?? r.shows.en ?? [])));
      if (r.near) checks.push(await near(page, Array.isArray(r.near) ? r.near : (r.near[lang] ?? r.near.en ?? [])));
      if (r.hides) checks.push(await absent(page, Array.isArray(r.hides) ? r.hides : (r.hides[lang] ?? r.hides.en ?? [])));
      if (theme || cfg.contrast) checks.push(await g9(page));
      if (theme) checks.push(await themeCheck(page));
      if (page.logs.early === false) checks.push({ id: "EARLY", ok: false, detail: "the page does not load the log collector first, so console errors and exceptions of its first moments were not seen (G1 is weaker): the e2e bundle's index.html must load it before the app" });
      const failed = checks.filter((c) => !c.ok);
      let shot = null;
      if (failed.length) { shot = path.join(out, "shots", key.replace(/[^a-z0-9]+/gi, "_") + ".png"); await page.screenshot(shot).catch(() => { shot = null; }); }
      for (const c of checks) results.push({ route: label, lane: r.lane ?? "int", persona: personaId, lang, width, assertion: c.id, ok: c.ok, detail: c.detail + untaggedNote(r.expectFail, c), tag: tagFor(r.expectFail, c), shot: c.ok ? null : shot, landed: where.path });
      console.log((failed.length ? "FAIL " : "PASS ") + key + "  -> " + where.path + (failed.length ? "  [" + failed.map((c) => c.id).join(",") + "]" : "") + "  \"" + where.text.slice(0, 50) + "\"");
      for (const c of failed) console.log("       " + c.id + ": " + c.detail);
    } catch (e) {
      results.push({ route: label, lane: r.lane ?? "int", persona: personaId, lang, width, assertion: "RUN", ok: false, detail: String(e.message).slice(0, 300), tag: null, shot: null });
      console.log("FAIL " + key + "  [RUN] " + e.message);
    } finally {
      await closePage(page);
      if (r.fault) { await clearFaults(); if (opt("--fault")) { const [match, status] = opt("--fault").split("="); await setFault({ match, status: Number(status || 500), times: 99 }); } }
    }
  }
  for (const f of flows) {
    const page = await openPage(); const key = "flow " + f.id + " | " + lang + " | " + width;
    try {
      if (!attached) await page.viewport(width, 844);
      if (driverName === "cdp") await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "local_storage,indexeddb,cache_storage,service_workers" });
      await reroute(page); await clearFaults();
      const ctx = { page, origin: site.origin, proxy: proxy.origin, supabaseUrl: new URL(supabaseUrl).origin, lang, width, theme, g9, assert: ALL, heading,
        signIn: async (persona) => page.init(seedScript(supabaseUrl, await sessionFor(proxy.origin, persona))), signOut: () => page.init(signedOutScript(supabaseUrl)),
        fault: setFault, clearFaults, ready: cfg.ready ?? null, g8: (opts) => g8(page, { errorSelector: cfg.errorSelector, ...opts }), absent: (texts) => absent(page, texts), allow: { allowConsole: (cfg.allowConsole ?? []).map((a) => a.text), allowOrigins, lang, width } };
      if (f.persona) await ctx.signIn(f.persona); else await ctx.signOut();
      const checks = await Promise.race([f.run(ctx), new Promise((_, rej) => setTimeout(() => rej(new Error("the flow passed its limit of " + (f.limitSec ?? 120) + " s")), (f.limitSec ?? 120) * 1000))]);
      if (!Array.isArray(checks) || !checks.length) throw new Error("the flow returned no checks: a flow that asserts nothing proves nothing");
      const failed = checks.filter((c) => !c.ok); let shot = null;
      if (failed.length) { shot = path.join(out, "shots", key.replace(/[^a-z0-9]+/gi, "_") + ".png"); await page.screenshot(shot).catch(() => { shot = null; }); }
      for (const c of checks) results.push({ route: "flow:" + f.id, lane: f.lane ?? "int", persona: f.persona ?? null, lang, width, assertion: c.id, ok: !!c.ok, detail: (c.detail ?? "") + untaggedNote(f.expectFail, c), tag: tagFor(f.expectFail, c), shot: c.ok ? null : shot });
      console.log((failed.length ? "FAIL " : "PASS ") + key + (failed.length ? "  [" + failed.map((c) => c.id).join(",") + "]" : "  " + checks.length + " checks"));
      for (const c of failed) console.log("       " + c.id + ": " + c.detail);
    } catch (e) {
      results.push({ route: "flow:" + f.id, lane: f.lane ?? "int", persona: f.persona ?? null, lang, width, assertion: "RUN", ok: false, detail: String(e.message).slice(0, 300), tag: null, shot: null });
      console.log("FAIL " + key + "  [RUN] " + e.message);
    } finally { await clearFaults().catch(() => {}); await closePage(page); }
  }
  if (opt("--fault")) { const f = await (await fetch(proxy.origin + "/__dev/fault", { signal: AbortSignal.timeout(5000) })).json(); console.log("suite: fault '" + opt("--fault") + "' fired " + f.fired.length + " time(s)");  if (!f.fired.length) { results.push({ route: "(run)", lane: "int", persona: null, lang, width, assertion: "FAULT", ok: false, detail: "the fault '" + opt("--fault") + "' was armed and no request of this run matched it: nothing was tested by it", tag: null, shot: null }); console.log("FAIL (run)  [FAULT] the armed fault matched no request"); } }
} catch (e) { fatal = e; console.error("suite: " + e.message); }
clearTimeout(timer);
await stopAll();
let left = [];
const mine = () => [["browser", browser?.pid], ["fake", upstream?.pid]].filter(([, p]) => p && alive(p));
let killedAgain = false;
for (let i = 0; i < 60; i++) {
  left = mine().map(([n, p]) => n + " " + p); if (!left.length) break;
  if (i === 20) { killedAgain = true; for (const [, p] of mine()) spawnSync("taskkill", ["/PID", String(p), "/T", "/F"], { stdio: "ignore", timeout: 15000 }); }
  await new Promise((r) => setTimeout(r, 500));
}
console.log("suite: cleanup: " + (left.length ? "STILL RUNNING after 30 s and a second stop: " + left.join(", ") : "browser and fake are gone" + (killedAgain ? " (after a second stop at 10 s)" : "")));

for (const r of results) if (r.ok && r.tag) r.unexpectedPass = true;
const stale = results.filter((r) => r.unexpectedPass);
const unjudged = results.filter((r) => r.assertion === "MACHINE");
const bad = results.filter((r) => !r.ok && !r.tag && r.assertion !== "MACHINE");
for (const r of unjudged) console.log("suite: NOT JUDGED " + r.route + " (" + (r.persona ?? "signed out") + "): " + r.detail);
fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ run, app: cfg.app, tier, lang, width, dist: dist ? path.resolve(dist) : baseUrl, driver: driverName, leg, theme, rows: results.map((r) => (theme ? { ...r, theme } : r)) }, null, 2) + "\n");
const groups = new Map();
for (const r of bad) { const k = r.lane + "|" + r.route + "|" + r.assertion; (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
for (const [k, list] of groups) {
  const [lane, route, id] = k.split("|");
  const name = (lane + "-" + route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") + "-" + id).replace(/--+/g, "-") + ".md";
  fs.writeFileSync(path.join(out, "jobs", name), "# JOB " + lane + ": " + route + " fails " + id + "\n\n" + list.map((r) => "- " + (r.persona ?? "signed out") + ", " + r.lang + ", " + r.width + " px: " + r.detail + (r.shot ? "\n  screenshot: " + r.shot.replace(/\\/g, "/") : "")).join("\n") + "\n\nRepro: node " + fileURLToPath(import.meta.url).replace(/\\/g, "/") + " --app " + opt("--app") + (dist ? " --dist " + dist : " --base-url " + baseUrl) + " --root " + root.replace(/\\/g, "/") + (opt("--locale-keys") ? " --locale-keys " + opt("--locale-keys") : "") + (route.startsWith("flow:") ? " --tier flows --only " + route.slice(5) : " --tier routes --only " + route) + " --lang " + list[0].lang + " --width " + list[0].width + "\n");
}
for (const r of stale) console.log("suite: TAG TO RETIRE " + r.route + " " + r.assertion + " passes now; its tag said: " + String(r.tag).slice(0, 100));
console.log("suite: " + results.filter((r) => r.ok).length + " checks passed, " + bad.length + " failed, " + results.filter((r) => !r.ok && r.tag).length + " failed as expected, " + stale.length + " tagged but passing; " + groups.size + " job file(s); results: " + path.join(out, "results.json").replace(/\\/g, "/") + (unjudged.length ? "; " + unjudged.length + " row(s) NOT JUDGED, the machine was saturated: run them again" : ""));
process.exit(fatal || left.length ? 2 : bad.length || (argv.includes("--strict-tags") && (stale.length || results.some((r) => !r.ok && r.tag))) ? 1 : unjudged.length ? 2 : 0);
