import fs from "node:fs";
import path from "node:path";

export const CAIRO = { latitude: 30.0444, longitude: 31.2357 };
export const MAADI = { latitude: 29.9602, longitude: 31.2569 };
export const NILE_PAWS = "c1111111-1111-4111-8111-111111111111";
const EXPECTATIONS = ["granted", "denied"];

const argvOpt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const toRadians = (d) => d * (Math.PI / 180);

export function distanceKm(from, to) {
  const dLat = toRadians(to.latitude - from.latitude);
  const dLon = toRadians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  const bounded = Math.max(0, Math.min(1, a));
  return 6371 * 2 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded));
}

export const shownDistance = (km, t) => (Math.round(km * 1000) < 1000 ? t.distance_metres.replace("{{value}}", String(Math.round(km * 1000))) : t.distance_km.replace("{{value}}", km.toFixed(1)));

function strings(lang) {
  const file = path.join(path.resolve(argvOpt("--root") ?? "."), "aleef-user-app/src/features/clinics/locales", lang + ".json");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const COUNT_LOCATION_READS = "try { (function () { var g = navigator.geolocation; if (!g || window.__locReads) return; window.__locReads = { current: 0, watch: 0 };" +
  " var c = g.getCurrentPosition.bind(g), w = g.watchPosition.bind(g);" +
  " g.getCurrentPosition = function () { window.__locReads.current++; return c.apply(null, arguments); };" +
  " g.watchPosition = function () { window.__locReads.watch++; return w.apply(null, arguments); }; })(); } catch (e) {}";

const expected = () => process.env.LOC_EXPECT;
const badSetup = () => [{ id: "N-LOC-SETUP", ok: false, detail: "LOC_EXPECT must be one of " + EXPECTATIONS.join(", ") + ", got " + JSON.stringify(expected() ?? null) }];
const bodyText = "document.body.innerText.replace(/\\s+/g, ' ')";
const permissionState = "(navigator.permissions && navigator.permissions.query ? navigator.permissions.query({ name: 'geolocation' }).then(function (r) { return r.state; }, function (e) { return 'query failed: ' + e.message; }) : 'no permissions api')";

async function setLocation(page, origin, state) {
  if (typeof page.send !== "function") return "the simulator (simctl)";
  if (state === "granted") {
    await page.send("Browser.grantPermissions", { origin, permissions: ["geolocation"] });
    await page.send("Emulation.setGeolocationOverride", { latitude: CAIRO.latitude, longitude: CAIRO.longitude, accuracy: 10 });
  } else await page.send("Browser.setPermission", { origin, permission: { name: "geolocation" }, setting: "denied" });
  return "the browser (cdp, local mimic)";
}

async function useLanguage(ctx, persona) {
  if (ctx.lang === "en") return;
  const langKey = JSON.parse(fs.readFileSync(argvOpt("--app"), "utf8")).langKey;
  if (langKey) await ctx.page.init("try { localStorage.setItem(" + JSON.stringify(langKey) + ", " + JSON.stringify(ctx.lang) + "); } catch (e) {}");
  if (!persona) return;
  const info = await fetch(ctx.proxy + "/__dev/info", { signal: AbortSignal.timeout(8000) }).then((r) => r.json());
  const uid = info.personas.find((p) => p.id === persona)?.uid;
  if (uid) await fetch(ctx.proxy + "/rest/v1/profiles?id=eq." + uid, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: ctx.lang }), signal: AbortSignal.timeout(8000) });
}

const DEBUG_SHELL_LOGS_THE_REFUSAL = "OS-PLUG-GLOC-0003";

async function generic(ctx, allowed = []) {
  const out = [];
  for (const fn of Object.values(ctx.assert)) out.push(await fn(ctx.page, { ...ctx.allow, allowConsole: [...ctx.allow.allowConsole, ...allowed], injectedFaults: [] }));
  return out;
}

async function picture(ctx, name) {
  const file = path.join(path.resolve(argvOpt("--out")), "screens", name + "-" + ctx.lang + ".png");
  await new Promise((r) => setTimeout(r, 1200));
  await ctx.page.screenshot(file);
  return fs.existsSync(file) ? path.basename(file) : null;
}

async function waitText(page, texts, ms) {
  const until = Date.now() + ms;
  for (;;) {
    const body = await page.eval(bodyText).catch(() => "");
    const hit = texts.find((t) => body.includes(t));
    if (hit || Date.now() > until) return { hit: hit ?? null, body };
    await new Promise((r) => setTimeout(r, 300));
  }
}

const signedOut = {
  id: "N-LOC-OUT", title: "signed out: no location prompt, and the location reads the app makes at start", persona: null, tiers: ["loc"], lane: "ios", limitSec: 90,
  async run(ctx) {
    if (!EXPECTATIONS.includes(expected())) return badSetup();
    await ctx.page.init(COUNT_LOCATION_READS);
    await useLanguage(ctx, null);
    const by = await setLocation(ctx.page, ctx.origin, expected());
    await ctx.page.goto(ctx.origin + "/");
    await ctx.page.settle(20000, 700, ctx.ready);
    await new Promise((r) => setTimeout(r, 2000));
    const reads = await ctx.page.eval("window.__locReads || null");
    const permission = await ctx.page.eval(permissionState);
    const checks = [{ id: "N-LOC-OUT-SEEN", ok: true, detail: "observation, " + expected() + " by " + by + ": permissions.query says " + permission + "; getCurrentPosition called " + (reads ? reads.current : "?") + " time(s), watchPosition " + (reads ? reads.watch : "?") + " (the counter " + (reads ? "was installed before the app" : "was NOT installed") + ")" }];
    checks.push({ id: "N-LOC-OUT-COUNTER", ok: reads !== null, detail: reads ? "" : "the read counter was not in the page: the observation above measured nothing" });
    return [...checks, ...(await generic(ctx))];
  },
};

const signedIn = {
  id: "N-LOC-IN", title: "signed in: the partner network with the OS location granted or denied", persona: "dina", tiers: ["loc"], lane: "ios", limitSec: 120,
  async run(ctx) {
    const want = expected();
    if (!EXPECTATIONS.includes(want)) return badSetup();
    const t = strings(ctx.lang);
    await useLanguage(ctx, "dina");
    const patch = await fetch(ctx.proxy + "/rest/v1/clinics?id=eq." + NILE_PAWS, { method: "PATCH", headers: { "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ location_url: MAADI.latitude + "," + MAADI.longitude }), signal: AbortSignal.timeout(8000) });
    const checks = [{ id: "N-LOC-SEED", ok: patch.ok, detail: patch.ok ? "" : "the fake refused the clinic's location (" + patch.status + ")" }];
    const by = await setLocation(ctx.page, ctx.origin, want);
    await ctx.page.goto(ctx.origin + "/owner/network");
    await ctx.page.settle(20000, 700, ctx.ready);
    const before = await ctx.page.eval(permissionState);
    const labels = [t.location_use_mine, t.location_refresh];
    const clicked = await ctx.page.eval("(function () { var want = " + JSON.stringify(labels) + "; var b = Array.prototype.find.call(document.querySelectorAll('button'), function (x) { return want.some(function (w) { return x.innerText.indexOf(w) >= 0; }); }); if (!b) return null; var said = b.innerText.trim(); b.click(); return said; })()");
    checks.push({ id: "N-LOC-BUTTON", ok: typeof clicked === "string", detail: clicked ? "tapped '" + clicked + "'" : "no button '" + labels.join("' or '") + "' on /owner/network" });
    if (want === "granted") {
      const km = shownDistance(distanceKm(CAIRO, MAADI), t);
      const distanceText = t.location_distance_approx.replace("{{distance}}", km);
      const seen = await waitText(ctx.page, [distanceText], 25000);
      checks.push({ id: "N-LOC-GRANTED", ok: seen.hit !== null, detail: seen.hit ? "shows '" + distanceText + "' (Cairo " + CAIRO.latitude + "," + CAIRO.longitude + " to Maadi, location by " + by + "), permission before the tap: " + before : "wanted '" + distanceText + "', permission before the tap: " + before + "; the screen says: " + seen.body.slice(0, 240) });
      const sorted = seen.body.includes(t.location_sorted_nearest);
      checks.push({ id: "N-LOC-SORTED", ok: sorted, detail: sorted ? "" : "'" + t.location_sorted_nearest + "' is not shown" });
    } else {
      const hint = ctx.page.native ? t.location_denied_hint_app : t.location_denied_hint;
      const seen = await waitText(ctx.page, [hint], 25000);
      checks.push({ id: "N-LOC-DENIED", ok: seen.hit !== null, detail: seen.hit ? "shows '" + hint + "', permission before the tap: " + before : "wanted '" + hint + "', permission before the tap: " + before + "; the screen says: " + seen.body.slice(0, 240) });
      const leaked = seen.body.includes(t.location_distance_approx.split("{{")[0].trim());
      checks.push({ id: "N-LOC-NO-DISTANCE", ok: !leaked, detail: leaked ? "a distance is shown with the location denied" : "" });
    }
    await picture(ctx, "network-location-" + want);
    return [...checks, ...(await generic(ctx, want === "denied" && ctx.page.native ? [DEBUG_SHELL_LOGS_THE_REFUSAL] : []))];
  },
};

const pictured = (id, route, persona, key) => ({
  id, title: "the screen of " + route + " as the phone shows it", persona, tiers: ["screens"], lane: "ios", limitSec: 60,
  async run(ctx) {
    await useLanguage(ctx, persona);
    await ctx.page.goto(ctx.origin + route);
    const settled = await ctx.page.settle(20000, 700, ctx.ready);
    const seen = await ctx.page.eval("location.pathname");
    const file = await picture(ctx, id.toLowerCase());
    return [{ id: "SCREEN", ok: settled && seen === key && file !== null, detail: "settled " + settled + ", at " + seen + ", picture " + file }, ...(await generic(ctx))];
  },
});

export const flows = [signedOut, signedIn, pictured("WELCOME", "/", null, "/"), pictured("LOGIN", "/auth/login", null, "/auth/login"), pictured("HOME", "/owner", "dina", "/owner")];
