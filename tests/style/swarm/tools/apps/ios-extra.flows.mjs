import fs from "node:fs";

const PAGES = {
  terms: { en: "Terms & Conditions", ar: "الشروط والأحكام" },
  privacy: { en: "Privacy Policy", ar: "سياسة الخصوصية" },
  "account-deletion": { en: "Delete your Aleef Pal account", ar: "حذف حسابك في أليف بال" },
};
const IN_THE_APP = ["terms", "privacy"];
const NEXT = { terms: "privacy", privacy: "terms", "account-deletion": "privacy" };
const BACK_ROUNDS = 10;
const SHOWN = "({ path: location.pathname, lang: document.documentElement.lang, dir: document.documentElement.dir, headings: [...document.querySelectorAll('h1')].filter((h) => h.getBoundingClientRect().height > 0).map((h) => h.textContent.trim()) })";
const BACK = "header button";

const option = (name) => process.argv[process.argv.indexOf(name) + 1];
const chooseLanguage = async (page, lang) => {
  const { langKey } = JSON.parse(fs.readFileSync(option("--app"), "utf8"));
  await page.init("localStorage.setItem(" + JSON.stringify(langKey) + ", " + JSON.stringify(lang) + ")");
};

const legal = {
  id: "LEGAL", title: "terms, privacy and account deletion in the chosen language: from the app, opened directly, and through each other", persona: null, tiers: ["T0", "T1", "flows"], lane: "int", limitSec: 170,
  async run({ page, origin, lang, ready, assert, allow }) {
    const checks = [];
    await chooseLanguage(page, lang);
    const address = (name) => "/" + name + (page.native ? "/index.html" : "/");
    const judge = async (id, name) => {
      await page.waitFor("location.pathname === '" + address(name) + "' && " + SHOWN + ".headings.length > 0", 10000).catch(() => {});
      await page.settle(15000);
      const seen = await page.eval(SHOWN);
      const right = seen.lang === lang && seen.dir === (lang === "ar" ? "rtl" : "ltr") && seen.headings.join() === PAGES[name][lang] && seen.path === address(name);
      checks.push({ id: id + "-" + name, ok: right, detail: right ? "" : "wanted '" + PAGES[name][lang] + "' in " + lang + " at " + address(name) + ", saw " + JSON.stringify(seen) });
    };
    for (const name of IN_THE_APP) {
      await page.goto(origin + "/auth/register");
      await page.settle(20000, 700, ready);
      await page.eval("(setTimeout(() => { history.pushState({}, '', '/" + name + "'); dispatchEvent(new PopStateEvent('popstate')); }, 50), true)");
      await judge("from-the-app", name);
    }
    for (const [name, next] of Object.entries(NEXT)) {
      await page.goto(origin + address(name));
      await judge("opened-directly", name);
      for (const check of Object.values(assert)) { const c = await check(page, allow); checks.push({ ...c, id: c.id + "@" + name }); }
      await page.click("#other");
      await judge("foot-link-of-" + name + "-to", next);
    }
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
