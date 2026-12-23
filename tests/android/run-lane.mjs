import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const lang = opt("--lang", "en");
const out = path.resolve(opt("--out", "proof"));
const serial = opt("--serial", "emulator-5554");
const journeys = ["J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8", "N10"];
const native = ["N1", "N2", "N3", "N4", "N5", "N6", "N7", "N8", "N9", "D4", "D7", "BAR"];
const part = opt("--part", "journeys");
const wanted = opt("--cases") ? opt("--cases").split(",") : part === "native" ? native : journeys;
const alive = () => String(spawnSync(process.env.ADB ?? "adb", ["-s", serial, "get-state"], { encoding: "utf8", timeout: 20000 }).stdout).trim() === "device";

function attempt(name, id, env = {}) {
  const minutes = name === "N10" ? 30 : 10;
  const dir = path.join(out, id);
  fs.mkdirSync(dir, { recursive: true });
  const r = spawnSync(process.execPath, [path.join(HERE, "outputs", "android-phone.mjs"), "--serial", serial, "--app", path.join(HERE, "cfg.json"), "--root", ROOT, "--port", "9564", "--cases", name, "--lang", lang, "--out", dir], { cwd: ROOT, encoding: "utf8", timeout: (minutes + 2) * 60000, maxBuffer: 1 << 26, env: { ...process.env, LIMIT_MIN: String(minutes), ...env } });
  const log = String(r.stdout ?? "") + String(r.stderr ?? "") + (r.error ? "\n" + r.error.message : "");
  fs.writeFileSync(path.join(dir, "run.log"), log);
  console.log("::group::" + id + " exit " + r.status + "\n" + log.slice(-6000) + "\n::endgroup::");
  return { code: r.status ?? 3, red: log.split("\n").filter((l) => l.startsWith("FAIL")).map((l) => l.slice(0, 160)) };
}

const rows = [];
const started = Date.now();
for (const name of wanted) {
  if (!alive()) { rows.push({ name, verdict: "NOT RUN", red: ["the emulator is gone"] }); continue; }
  const first = attempt(name, name);
  let verdict = first.code === 0 ? "GREEN" : "RED";
  if (first.code !== 0 && Date.now() - started < 80 * 60000) {
    const again = [attempt(name, name + "-rerun1")];
    if (again[0].code === 0) { again.push(attempt(name, name + "-rerun2")); if (again[1].code === 0) verdict = "FLAKY"; }
  }
  rows.push({ name, verdict, red: first.red });
}
if (!opt("--cases") && part === "journeys" && alive()) {
  const planted = attempt("J6", "PLANTED", { PLANT: "/rest/v1/support_requests" });
  rows.push({ name: "PLANTED (J6 with support_requests answering 500)", verdict: planted.red.some((l) => /REQUEST-SENT/.test(l)) ? "RED AS PLANTED" : "PLANT NOT SEEN", red: planted.red });
}
if (wanted.includes("J6") && alive()) {
  const planted = attempt("J6", "PLANTED-PICTURE", { PLANT: "/storage/v1/object/sign/support-attachments" });
  rows.push({ name: "PLANTED (J6 with the signing of the picture answering 500)", verdict: planted.red.some((l) => /PICTURE/.test(l)) ? "RED AS PLANTED" : "PLANT NOT SEEN", red: planted.red });
}
const table = ["| case (" + lang + ") | verdict | first red rows |", "|---|---|---|", ...rows.map((r) => "| " + r.name + " | " + r.verdict + " | " + r.red.slice(0, 3).join("<br>").replace(/\|/g, "/") + " |")].join("\n") + "\n";
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "lane.md"), table);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
console.log(table);
process.exit(rows.some((r) => r.verdict !== "GREEN" && r.verdict !== "FLAKY" && r.verdict !== "RED AS PLANTED") ? 1 : 0);
