import fs from "node:fs";
import path from "node:path";
import { startFaultProxy, startStatic, startUpstream } from "../style/swarm/tools/suite/fake.mjs";
import { seedScript, sessionFor, setProfileLanguage } from "../style/swarm/tools/suite/login.mjs";
import { launch } from "../style/swarm/tools/suite/drivers/cdp.mjs";

const out = path.resolve(process.argv[2] ?? "proof/message");
const suite = JSON.parse(fs.readFileSync("tests/style/swarm/tools/apps/aleef-user-app.suite.json", "utf8"));
fs.mkdirSync(out, { recursive: true });
const started = [];
const seen = [];
try {
  const upstream = await startUpstream({ cmd: suite.fake.cmd, port: 30561, health: suite.fake.health }); started.push(upstream);
  const proxy = await startFaultProxy({ port: 9100, upstream: upstream.origin }); started.push(proxy);
  const site = await startStatic({ dir: "www", port: 9101 }); started.push(site);
  const browser = await launch({ port: 9567, profileDir: path.join(out, "profile"), width: 1440, height: 900, exe: process.env.SUITE_BROWSER });
  started.push({ close: async () => { try { process.kill(browser.pid, "SIGKILL"); } catch {} await browser.close(); } });
  for (const width of [1024, 1440]) for (const lang of ["en", "ar"]) {
    const page = await browser.open();
    await page.send("Storage.clearDataForOrigin", { origin: site.origin, storageTypes: "all" });
    await page.viewport(width, 900);
    const session = await sessionFor(proxy.origin, "dina");
    await setProfileLanguage(upstream.origin, session, lang);
    await page.init(seedScript(proxy.origin, session));
    await page.init("try { localStorage.setItem(" + JSON.stringify(suite.langKey) + ", " + JSON.stringify(lang) + "); } catch (e) {}");
    await page.goto(site.origin + "/owner/profile/edit");
    await page.settle(20000, 800, null);
    const under = await page.eval("(() => { const b = document.querySelector('form button[type=submit]'); if (!b) return 'no button'; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.contains(e) ? 'the button' : e.closest('#boot') ? 'the start film' : e.outerHTML.slice(0, 80); })()");
    console.log(lang, width, "a click after settle alone would hit: " + under);
    await page.settle(20000, 800, suite.ready);
    await page.click("form button[type=submit]");
    await page.waitFor("!!document.querySelector('[data-sonner-toast]')", 10000).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 900));
    const message = await page.eval("(() => { const t = document.querySelector('[data-sonner-toast]'); if (!t) return null; const box = t.getBoundingClientRect(); const covered = [...document.querySelectorAll('button, a[href], input')].filter((e) => !t.contains(e)).filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top; }).map((e) => (e.innerText || e.getAttribute('aria-label') || e.name || e.tagName).trim().slice(0, 30)); return { left: Math.round(box.left), top: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height), text: t.innerText, covered }; })()");
    await page.screenshot(path.join(out, "message-" + lang + "-" + width + ".png"));
    seen.push({ lang, width, message });
    console.log(lang, width, JSON.stringify(message));
    await page.close();
  }
} finally {
  for (const part of started.reverse()) await part.close();
  fs.rmSync(path.join(out, "profile"), { recursive: true, force: true });
  fs.writeFileSync(path.join(out, "message.json"), JSON.stringify(seen, null, 1) + "\n");
}
process.exit(seen.length === 4 && seen.every((entry) => entry.message && !entry.message.covered.length) ? 0 : 1);
