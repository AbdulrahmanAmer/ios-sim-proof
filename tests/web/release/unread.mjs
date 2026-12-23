import { spawnSync } from "node:child_process";

const suite = process.env.SUITE;
const run = (lang, width, theme, env = {}) => {
  const name = [lang, width, theme].join("-") + (env.PLANT_ANSWER ? "-planted" : "");
  const r = spawnSync(process.execPath, [suite + "/run.mjs", "--app", "tests/web/release/unread.suite.json", "--tier", "flows", "--root", "tests/app", "--dist", "www", "--lang", lang, "--width", width, "--fake-port", "9100", "--site-port", "9101", "--driver", "cdp", "--out", "proof/unread/" + name], { encoding: "utf8", timeout: 420000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, THEME: theme, SHOTS: "proof/unread/shots" + (env.PLANT_ANSWER ? "-planted" : ""), ...env } });
  const text = (r.stdout ?? "") + (r.stderr ?? "");
  console.log("== " + name + " exit " + r.status + "\n" + text);
  return { name, ok: r.status === 0 && /suite: [1-9]\d* checks passed, 0 failed/.test(text), text, status: r.status };
};
const results = [];
for (const lang of ["en", "ar"]) for (const width of ["390", "1440"]) for (const theme of ["light", "dark"]) results.push(run(lang, width, theme));
const planted = run("en", "390", "light", { PLANT_ANSWER: "1" });
const caught = planted.status === 1 && planted.text.includes("red ACCOUNT-UNREAD.says-no-server:");
for (const r of results) console.log((r.ok ? "ok   " : "RED  ") + r.name + "  " + (r.text.match(/^suite: .*? failed,/m)?.[0] ?? "no result"));
console.log((caught ? "ok   " : "RED  ") + "planted: the server answers, the check goes red on says-no-server");
process.exit(results.every((r) => r.ok) && caught ? 0 : 1);
