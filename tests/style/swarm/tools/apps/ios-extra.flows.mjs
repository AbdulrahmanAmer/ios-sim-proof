import fs from "node:fs";

const PAGES = {
  terms: { en: "Terms & Conditions", ar: "الشروط والأحكام" },
  privacy: { en: "Privacy Policy", ar: "سياسة الخصوصية" },
  "account-deletion": { en: "Delete your Aleef Pal account", ar: "حذف حسابك في أليف بال" },
};
const IN_THE_APP = ["terms", "privacy"];
const BACK_ROUNDS = 10;
const SHOWN = "({ path: location.pathname, lang: document.documentElement.lang, dir: document.documentElement.dir, headings: [...document.querySelectorAll('h1')].filter((h) => h.getBoundingClientRect().height > 0).map((h) => h.textContent.trim()) })";
const BACK = "header button";

const option = (name) => process.argv[process.argv.indexOf(name) + 1];
const chooseLanguage = async (page, lang) => {
  const { langKey } = JSON.parse(fs.readFileSync(option("--app"), "utf8"));
  await page.init("localStorage.setItem(" + JSON.stringify(langKey) + ", " + JSON.stringify(lang) + ")");
};

const legal = {
  id: "LEGAL", title: "terms, privacy and account deletion open in the chosen language", persona: null, tiers: ["T0", "T1", "flows"], lane: "w2", limitSec: 120,
  async run({ page, origin, lang, ready, assert, allow }) {
    const checks = [];
    await chooseLanguage(page, lang);
    for (const [name, heading] of Object.entries(PAGES)) {
      if (IN_THE_APP.includes(name)) {
        await page.goto(origin + "/auth/register");
        await page.settle(20000, 700, ready);
        await page.eval("(setTimeout(() => { history.pushState({}, '', '/" + name + "'); dispatchEvent(new PopStateEvent('popstate')); }, 50), true)");
        await page.waitFor("location.search === '?lang=" + lang + "'", 10000).catch(() => {});
      } else await page.goto(origin + "/" + name + (page.native ? "/index.html" : "/") + "?lang=" + lang);
      await page.settle(15000);
      const seen = await page.eval(SHOWN);
      const right = seen.lang === lang && seen.dir === (lang === "ar" ? "rtl" : "ltr") && seen.headings.join() === heading[lang] && seen.path.startsWith("/" + name);
      checks.push({ id: "in-language-" + name, ok: right, detail: right ? "" : "wanted '" + heading[lang] + "' in " + lang + ", saw " + JSON.stringify(seen) });
      for (const check of Object.values(assert)) { const c = await check(page, allow); checks.push({ ...c, id: c.id + "@" + name }); }
    }
    await page.goto(origin + "/terms" + (page.native ? "/index.html" : "/") + "?lang=" + lang);
    await page.settle(15000);
    await page.click("#other");
    await page.waitFor("location.pathname.startsWith('/privacy')", 10000).catch(() => {});
    await page.waitFor("[...document.querySelectorAll('h1')].some((h) => h.getBoundingClientRect().height > 0)", 10000).catch(() => {});
    await page.settle(15000);
    const next = await page.eval(SHOWN);
    checks.push({ id: "language-kept-to-the-next-page", ok: next.headings.join() === PAGES.privacy[lang], detail: "from /terms in " + lang + " her tap on the privacy link opened " + JSON.stringify(next) });
    return checks;
  },
};

const backFromAddPet = {
  id: "BACK", title: "Back from Add Pet, " + BACK_ROUNDS + " times", persona: "dina", tiers: ["T0", "T1", "flows"], lane: "w9", limitSec: 150,
  async run({ page, origin, ready }) {
    const stuck = [];
    for (let n = 1; n <= BACK_ROUNDS; n++) {
      await page.goto(origin + "/owner/pets/new");
      await page.settle(20000, 700, ready);
      await page.click(BACK);
      await page.waitFor("location.pathname === '/owner/pets'", 6000).catch(() => stuck.push(n));
    }
    return [{ id: "back-every-time", ok: stuck.length === 0, detail: stuck.length ? "still on Add Pet after Back in round " + stuck.join(", ") + " of " + BACK_ROUNDS : "" }];
  },
};

export const extra = [legal, backFromAddPet];
