import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startFaultProxy, startStatic, startUpstream } from "../../swarm/tools/suite/fake.mjs";
import { seedScript, sessionFor, setProfileLanguage, signedOutScript } from "../../swarm/tools/suite/login.mjs";
import { launch } from "../../swarm/tools/suite/drivers/cdp.mjs";
import { makeContext } from "../../swarm/tools/suite/flows/kit.mjs";
import { makeApi } from "../../swarm/tools/apps/aleef-clinic.flows/shared.mjs";
import { loadWords } from "../flows/words.mjs";
import { LANE_IDS, LAYOUTS, NOT_REACHED, SCREENS } from "./screens.mjs";
import { twice } from "./twice.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at >= 0 ? process.argv[at + 1] : fallback; };
const appDir = path.resolve(option("--app-dir", "aleef-clinic"));
const out = path.resolve(option("--out", "pictures"));
const lang = option("--lang", "en");
const only = option("--only");
const ids = option("--ids")?.split(",") ?? LANE_IDS[process.env.GITHUB_REF_NAME];
const width = Number(option("--width", LAYOUTS[lang]));
const height = width < 600 ? 844 : 900;
const FAKE_PORT = 9100;
process.env.CLINIC_FAKE_SUPABASE_URL ??= "http://127.0.0.1:" + FAKE_PORT;
const preview = path.join(here, "../../../preview/fake-supabase.mjs");
const fakeCmd = ["node", "--import", pathToFileURL(path.join(here, "../fake/hook.mjs")).href, preview, "clinic", "{port}"];
const freePort = () => new Promise((resolve) => { const server = net.createServer(); server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); }); });

fs.mkdirSync(out, { recursive: true });
const fontFile = path.join(appDir, "../aleef-user-app/public/fonts/PlusJakartaSans.woff2");
const fontScript = fs.existsSync(fontFile)
  ? "(() => { const add = () => { const style = document.createElement('style'); style.textContent = \"@font-face{font-family:'Plus Jakarta Sans';font-weight:400 800;src:url(data:font/woff2;base64," + fs.readFileSync(fontFile).toString("base64") + ") format('woff2')}\"; document.head.append(style); }; document.head ? add() : addEventListener('DOMContentLoaded', add); })();"
  : "";
const words = loadWords(lang, path.join(appDir, "src"));
const results = [];
const started = [];
try {
  const upstream = await startUpstream({ cmd: fakeCmd, port: await freePort(), health: "/__health" }); started.push(upstream);
  const proxy = await startFaultProxy({ port: FAKE_PORT, upstream: upstream.origin }); started.push(proxy);
  const site = await startStatic({ dir: path.join(appDir, "dist-e2e"), port: await freePort() }); started.push(site);
  const browser = await twice(() => launch({ port: 9566, profileDir: path.join(out, ".profile"), width, height, exe: process.env.SUITE_BROWSER }));
  started.push({ close: async () => { if (process.platform !== "win32") { try { process.kill(browser.pid, "SIGKILL"); } catch {} } await browser.close(); } });
  const api = makeApi(proxy.origin);

  for (const [id, name, screen] of SCREENS) {
    const file = id + "_" + name + "__" + lang + "-" + width + ".png";
    if ((only && !file.startsWith(only)) || (ids && !ids.includes(id))) continue;
    const page = await browser.open();
    let problem = null;
    try {
      await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
      await api.send("/__dev/reset", { body: {} });
      await api.send("/__dev/fault", { method: "DELETE" });
      await page.viewport(width, height);
      await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      if (screen.as) {
        const session = await sessionFor(proxy.origin, screen.as);
        await setProfileLanguage(upstream.origin, session, lang);
        await page.init(seedScript(proxy.origin, session));
      } else await page.init(signedOutScript(proxy.origin));
      await page.init("try { localStorage.setItem('i18nextLng', '" + lang + "'); localStorage.setItem('permissions_asked', 'true'); } catch (e) {}");
      if (fontScript) await page.init(fontScript);
      if (screen.camera) await page.init(screen.camera);
      const official = { page, lang, width, origin: site.origin, proxy: proxy.origin, signOut: async () => {} };
      const c = makeContext({ official, supabaseUrl: proxy.origin, root: "", locale: words, recordCheck: () => {}, generic: async () => {}, applyMutation: async () => {} });
      c.api = api;
      c.origin = site.origin;
      c.named = async (label) => {
        await page.waitFor("(() => { document.querySelectorAll('[data-shot]').forEach((e) => e.removeAttribute('data-shot')); const hit = [...document.querySelectorAll('input, textarea, button, [role=combobox]')].find((e) => e.getClientRects().length && [e.getAttribute('aria-label'), e.getAttribute('placeholder'), ...[...(e.labels || [])].map((l) => l.innerText)].some((n) => (n || '').trim().startsWith(" + JSON.stringify(label) + "))); hit?.setAttribute('data-shot', '1'); return !!hit; })()", 8000);
        return "[data-shot]";
      };
      c.type = async (label, value) => page.type(await c.named(label), value);
      c.press = async (label) => page.click(await c.named(label));
      if (screen.before) await screen.before(c);
      if (screen.fault) await api.send("/__dev/fault", { body: { times: 1, ...screen.fault } });
      await page.goto(site.origin + screen.path);
      if (screen.early) await c.sleep(1500);
      else await page.settle(20000, 800, null);
      if (screen.wait) await c.sleep(screen.wait);
      if (screen.then) {
        try { await screen.then(c); await c.sleep(900); } catch (error) { problem = "the screen was photographed without its dialog: " + String(error.message).slice(0, 200); }
      }
      await page.eval("document.fonts.ready.then(() => true)");
      await page.screenshot(path.join(out, file));
      if (id.startsWith("S-L")) console.log("AT   " + file + "  " + decodeURIComponent(await page.eval("location.pathname + (location.hash ? '#(' + (location.hash.length - 1) + ' letters)' : '')")) + "  title: " + await page.eval("document.title"));
      const extra = await page.eval("Math.max(0, document.documentElement.scrollHeight - window.innerHeight)");
      if (extra > 20 && !screen.then) {
        await page.viewport(width, Math.min(5000, height + Math.ceil(extra)));
        await c.sleep(700);
        await page.screenshot(path.join(out, file.replace(".png", "_full.png")));
      }
      if (problem) fs.renameSync(path.join(out, file), path.join(out, file.replace(".png", "_NO-DIALOG.png")));
    } catch (error) {
      problem = "no picture: " + String(error.message).slice(0, 200);
    } finally {
      await page.close().catch(() => {});
    }
    const broke = [...page.logs.exceptions, ...page.logs.console.filter((line) => /^(Uncaught|\w*Error)/.test(line))].slice(0, 3);
    const asked = process.env.CLINIC_BUILD_ASKS_PICTURES ? 0 : (await api.send("/__dev/calls", { method: "GET" })).body.filter((call) => call.name === "get_clinic_pet_pictures").length;
    if (asked) console.log("RED  " + file + "  the app asked for pet pictures, " + asked + " time(s)");
    results.push({ id, name, file, problem, ...(broke.length ? { broke } : {}), ...(asked ? { asked } : {}) });
    for (const line of broke) console.log("BROKE " + file + "  " + line);
    console.log((problem ? "MISS " : "OK   ") + file + (problem ? "  " + problem : ""));
  }
} finally {
  for (const part of started.reverse()) await part.close();
  try { fs.rmSync(path.join(out, ".profile"), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.log("profile left behind: " + error.code); }
  fs.writeFileSync(path.join(out, "shots-" + lang + ".json"), JSON.stringify({ lang, width, results, notReached: NOT_REACHED }, null, 1) + "\n");
}
const missed = results.filter((result) => result.problem).length;
console.log("shots: " + (results.length - missed) + " of " + results.length + " as asked, " + missed + " with a problem");
process.exit(results.length && missed < results.length / 2 ? 0 : 1);
