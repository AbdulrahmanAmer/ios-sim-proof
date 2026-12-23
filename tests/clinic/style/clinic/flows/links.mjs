import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [DIST, OUT] = process.argv.slice(2, 4).map((one) => path.resolve(one));
const SUITE = process.env.SUITE ? pathToFileURL(path.resolve(process.env.SUITE) + "/") : new URL("../../swarm/tools/suite/", import.meta.url);
const HOOK = process.env.FAKE_HOOK ?? "./style/clinic/fake/hook.mjs";
const { startFaultProxy, startStatic, startUpstream } = await import(new URL("fake.mjs", SUITE));
const { seedScript, sessionFor, setProfileLanguage, signedOutScript } = await import(new URL("login.mjs", SUITE));
const { launch } = await import(new URL("drivers/cdp.mjs", SUITE));

const SITE = 9300, API = 9100, FAKE = 9101, BROWSER = 9566;
const WIDTHS = [[390, 844], [1440, 900]];
const offer = "a".repeat(64), draft = "d1000000-0000-4000-8000-000000000001", signature = "b".repeat(64);
const codeOf = (hex) => Buffer.from(hex, "hex").toString("base64url");
const offerCode = codeOf(offer), signingCode = codeOf(draft.replaceAll("-", "") + signature);
const arabic = "\u0639\u064a\u0627\u062f\u0629-\u0627\u0644\u0646\u064a\u0644";
const LONG = { offer: "/agreement/propose#" + offer, signing: "/agreement/sign#" + draft + "." + signature, broken: "/agreement/propose#" + "a".repeat(62) };
const CASES = [
  ["offer-long", "offer", LONG.offer],
  ["offer-short", "offer", "/agreement/nile-paws-clinic#" + offerCode],
  ["offer-arabic-name", "offer", "/agreement/" + arabic + "#" + offerCode],
  ["offer-encoded-name", "offer", "/agreement/" + encodeURIComponent(arabic) + "#" + offerCode],
  ["offer-stand-in-name", "offer", "/agreement/clinic-partnership#" + offerCode],
  ["offer-invitation", "offer", "/partner-invitation#" + offerCode],
  ["signing-long", "signing", LONG.signing],
  ["signing-short", "signing", "/agreement/nile-paws-clinic#" + signingCode],
  ["signing-invitation", "signing", "/partner-invitation#" + signingCode],
  ["broken-long", "broken", LONG.broken],
  ["wrong-31-bytes", "broken", "/agreement/nile-paws-clinic#" + codeOf(offer.slice(2))],
  ["wrong-33-bytes", "broken", "/agreement/nile-paws-clinic#" + codeOf(offer + "aa")],
  ["wrong-letters", "broken", "/agreement/nile-paws-clinic#" + offerCode.slice(0, -2) + "+/"],
];
const SECRETS = [offer, signature, offerCode, signingCode];
const only = process.argv.includes("--shots"), MAP = process.argv.includes("--map");
const refererOf = (headers) => headers?.Referer ?? headers?.referer;
const watchReferers = (page) => {
  const sent = [], byId = new Map();
  const of = (id) => {
    if (!byId.has(id)) { const one = { url: "", referer: undefined }; byId.set(id, one); sent.push(one); }
    return byId.get(id);
  };
  page.on(({ method, params }) => {
    if (method === "Network.requestWillBeSent") Object.assign(of(params.requestId), { url: params.request.url }, refererOf(params.request.headers) ? { referer: refererOf(params.request.headers) } : {});
    if (method === "Network.requestWillBeSentExtraInfo" && refererOf(params.headers)) of(params.requestId).referer = refererOf(params.headers);
  });
  return sent;
};

const closing = [], results = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
fs.mkdirSync(OUT, { recursive: true });
try {
  closing.push(await startUpstream({ cmd: ["node", "--import", HOOK, "preview/fake-supabase.mjs", "clinic", "{port}"], port: FAKE }));
  const api = await startFaultProxy({ port: API, upstream: "http://127.0.0.1:" + FAKE });
  closing.push(api);
  const site = await startStatic({ dir: DIST, port: SITE });
  closing.push(site);
  const browser = await launch({ port: BROWSER, profileDir: path.join(OUT, ".profile") });
  closing.push(browser);
  const send = async (method, route, body) => {
    const response = await fetch(api.origin + route, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(method + " " + route.split("?")[0] + ": " + response.status);
  };

  if (process.argv.includes("--language")) {
    for (const [kind, address] of process.argv.includes("--long") ? [["offer", LONG.offer], ["signing", LONG.signing]] : [["offer", "/agreement/nile-paws-clinic#" + offerCode], ["signing", "/agreement/nile-paws-clinic#" + signingCode]]) {
      for (const lang of ["en", "ar"]) for (const theme of ["light", "dark"]) for (const size of [[320, 640], [390, 844], [768, 1024], [1440, 900]]) {
        const page = await browser.open();
        const result = { name: ["language", kind, lang, theme, size[0]].join("_"), kind: "language", faults: [] };
        try {
          await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
          await send("POST", "/__dev/reset", {});
          await send("PATCH", "/rest/v1/_proposals?token=eq." + offer, { language: lang });
          await page.viewport(...size);
          await page.init(signedOutScript(api.origin));
          await page.init("try { localStorage.setItem('i18nextLng', '" + lang + "'); localStorage.setItem('theme', '" + theme + "'); localStorage.setItem('permissions_asked', 'true'); } catch (e) {}");
          await page.goto(site.origin + address);
          await page.settle(20000, 900, null);
          await page.waitFor("!document.getElementById('boot')", 20_000);
          await page.settle(8000, 900, null);
          const seen = await page.eval("(() => { const buttons = [...document.querySelectorAll('button')].filter((one) => ['English', '\\u0627\\u0644\\u0639\\u0631\\u0628\\u064a\\u0629'].includes(one.textContent.trim()) && one.closest('[role=dialog]')); return { inside: buttons.filter((one) => { const box = one.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && box.height >= 44; }).length, asked: buttons.length, sideways: document.documentElement.scrollWidth - innerWidth, dark: document.documentElement.classList.contains('dark') }; })()");
          Object.assign(result, seen);
          if (seen.sideways > 1) result.culprits = await page.eval("[...document.querySelectorAll('body *')].filter((one) => { const box = one.getBoundingClientRect(); return box.width && (box.right > innerWidth + 1 || box.left < -1) && !(one.parentElement && (() => { const up = one.parentElement.getBoundingClientRect(); return up.right > innerWidth + 1 || up.left < -1; })()); }).slice(0, 6).map((one) => { const box = one.getBoundingClientRect(); return one.tagName.toLowerCase() + '.' + String(one.className.baseVal ?? one.className).trim().replace(/\\s+/g, '.').slice(0, 60) + ' ' + Math.round(box.left) + '..' + Math.round(box.right) + ' \'' + one.textContent.trim().slice(0, 40) + '\''; })");
          if (seen.asked !== 2) result.faults.push("the language window has " + seen.asked + " language buttons");
          else if (seen.inside !== 2) result.faults.push("a language button is cut off or under 44 px");
          if (seen.sideways > 1) result.faults.push("the page scrolls sideways by " + seen.sideways + " px");
          if (seen.dark !== (theme === "dark")) result.faults.push("the theme is not " + theme);
          await page.screenshot(path.join(OUT, result.name + ".png"));
        } catch (error) {
          result.faults.push("stopped: " + String(error.message).split(/\r?\n/)[0].slice(0, 160));
        } finally {
          await page.close().catch(() => {});
        }
        results.push(result);
        console.log((result.faults.length ? "RED  " : "OK   ") + result.name + (result.faults.length ? "  " + result.faults.join("; ") : "") + (result.culprits ? "  CULPRITS " + JSON.stringify(result.culprits) : ""));
      }
    }
  } else for (const lang of ["en", "ar"]) {
    for (const who of ["signed-out", "signed-in"]) {
      for (const size of WIDTHS) {
        const seen = {};
        for (const [name, kind, address] of CASES) {
          const page = await browser.open();
          const result = { name, kind, lang, who, width: size[0], faults: [] };
          const sent = watchReferers(page);
          try {
            await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
            await send("POST", "/__dev/reset", {});
            await send("PATCH", "/rest/v1/_proposals?token=eq." + offer, { language: lang });
            await page.viewport(...size);
            if (who === "signed-in") {
              const session = await sessionFor(api.origin, kind === "signing" ? "signer" : "owner");
              await setProfileLanguage(api.origin, session, lang);
              await page.init(seedScript(api.origin, session));
            } else await page.init(signedOutScript(api.origin));
            await page.init("try { localStorage.setItem('i18nextLng', '" + lang + "'); localStorage.setItem('permissions_asked', 'true'); } catch (e) {}");
            await page.goto(site.origin + address);
            await page.settle(20000, 900, null);
            const opened = Date.now();
            const gone = await page.waitFor("!document.getElementById('boot')", 20_000).then(() => true, () => false);
            result.filmLeftAfter = gone ? Date.now() - opened : null;
            if (!gone) result.faults.push("the start film never leaves");
            await page.settle(8000, 700, null);
            const end = await page.eval("({ path: location.pathname, hash: location.hash, title: document.title, heading: (document.querySelector('h1') || document.querySelector('h2') || {}).textContent || '', words: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400) })");
            result.endsOn = end.path;
            result.heading = end.heading.trim().slice(0, 80);
            const asked = page.logs.requests.map(({ url }) => url).filter((url) => !url.startsWith(site.origin + address.split("#")[0] + "#"));
            if (SECRETS.some((secret) => end.title.includes(secret) || end.words.includes(secret))) result.faults.push("the code is on the page or in the title");
            if (SECRETS.some((secret) => asked.some((url) => url.split("#")[0].includes(secret)))) result.faults.push("the code is in a request address");
            if (SECRETS.some((secret) => sent.some(({ referer }) => referer?.includes(secret)))) result.faults.push("the code is in a referer");
            const same = seen[kind];
            if (!same) seen[kind] = result;
            else if (same.endsOn !== result.endsOn || same.heading !== result.heading) result.faults.push("ends on " + result.endsOn + " '" + result.heading + "', the long form on " + same.endsOn + " '" + same.heading + "'");
            if (kind !== "broken" && end.hash.includes(address.split("#")[1].slice(0, 20)) && name !== kind + "-long") result.faults.push("the short code stays in the address");
            if (only || result.faults.length || lang + size[0] === "en390") await page.screenshot(path.join(OUT, [name, who, lang, size[0]].join("_") + ".png"));
          } catch (error) {
            result.faults.push("stopped: " + String(error.message).split(/\r?\n/)[0].slice(0, 160));
          } finally {
            await page.close().catch(() => {});
          }
          results.push(result);
          console.log((result.faults.length ? "RED  " : "OK   ") + [name, who, lang, size[0]].join(" ") + (result.faults.length ? "  " + result.faults.join("; ") : "  -> " + result.endsOn));
        }
      }
    }
  }
  if (MAP) {
    const outside = await launch({ port: BROWSER + 1, profileDir: path.join(OUT, ".profile-map"), outside: true });
    closing.push(outside);
    for (const size of WIDTHS) {
      const page = await outside.open(), sent = watchReferers(page);
      const result = { name: "map-on-the-signing-step", kind: "map", lang: "en", who: "signed-in", width: size[0], faults: [] };
      try {
        await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
        await send("POST", "/__dev/reset", {});
        await page.viewport(...size);
        const session = await sessionFor(api.origin, "signer");
        await setProfileLanguage(api.origin, session, "en");
        await page.init(seedScript(api.origin, session));
        await page.init("try { localStorage.setItem('i18nextLng', 'en'); localStorage.setItem('permissions_asked', 'true'); } catch (e) {}");
        await page.goto(site.origin + "/partner-invitation#" + signingCode);
        await page.settle(20000, 900, null);
        await page.eval("(() => { const next = [...document.querySelectorAll('button')].find((one) => /next|continue|start|review/i.test(one.textContent) && !one.disabled); if (next) next.click(); return Boolean(next); })()");
        await sleep(1500);
        result.stepSet = await page.eval("(() => { const name = Object.keys(localStorage).find((key) => key.startsWith('aleef:clinic:agreement-registration:')); if (!name) return false; localStorage.setItem(name, JSON.stringify({ ...JSON.parse(localStorage.getItem(name)), reviewStep: 2 })); location.reload(); return true; })()");
        await sleep(3500);
        if (!(await page.eval("Boolean(document.querySelector('.leaflet-container'))"))) {
          await page.eval("(() => { const open = [...document.querySelectorAll('button')].find((one) => /map|location|pin/i.test(one.textContent + (one.getAttribute('aria-label') || ''))); if (open) { open.scrollIntoView({ block: 'center' }); open.click(); } return Boolean(open); })()");
          await sleep(2500);
        }
        await page.eval("(() => { const map = document.querySelector('.leaflet-container'); if (map) map.scrollIntoView({ block: 'center' }); })()");
        await sleep(6000);
        const tiles = sent.filter(({ url }) => url.includes("tile.openstreetmap.org"));
        result.tiles = tiles.length;
        result.loaded = await page.eval("[...document.querySelectorAll('img.leaflet-tile')].filter((tile) => tile.naturalWidth > 0).length");
        result.tileReferers = [...new Set(tiles.map(({ referer }) => (referer ?? "none").replace(site.origin, "<site>")))];
        if (!tiles.length) result.faults.push("no map tile was asked for");
        else if (!result.loaded) result.faults.push("no map tile loaded");
        if (tiles.some(({ referer }) => referer !== site.origin + "/")) result.faults.push("a tile was not asked with the site alone as referer");
        if (SECRETS.some((secret) => sent.some(({ referer, url }) => referer?.includes(secret) || url.split("#")[0].includes(secret)))) result.faults.push("the code left the browser");
        await page.screenshot(path.join(OUT, "map_" + size[0] + ".png"));
      } catch (error) {
        result.faults.push("stopped: " + String(error.message).split(/\r?\n/)[0].slice(0, 160));
      } finally {
        await page.close().catch(() => {});
      }
      results.push(result);
      console.log((result.faults.length ? "RED  " : "OK   ") + JSON.stringify(result));
    }
  }
} finally {
  for (const one of closing.reverse()) await Promise.resolve(one.close()).catch((error) => console.error("close:", error.message));
  try { fs.rmSync(path.join(OUT, ".profile"), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.log("profile left behind: " + error.code); }
  fs.writeFileSync(path.join(OUT, "links.json"), JSON.stringify(results, null, 1));
}
const red = results.filter((one) => one.faults.length).length;
console.log(results.length + " opened, " + red + " red");
process.exitCode = red || results.filter((one) => one.kind !== "map").length !== (process.argv.includes("--language") ? 32 : 2 * 2 * WIDTHS.length * CASES.length) ? 1 : 0;
