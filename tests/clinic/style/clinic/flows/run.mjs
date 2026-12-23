import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, "../../swarm/tools");
const argv = process.argv.slice(2);
const option = (name, fallback) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : fallback; };

const id = option("--only");
if (id && !/^K([1-9]|1[0-9])$/.test(id)) { console.error("usage: node run.mjs [--only K<1..19>] [--plant] [--dist <e2e bundle built with VITE_E2E_FAKE_URL=http://127.0.0.1:9100>] [--app-dir <aleef-clinic folder>] [--driver cdp] [--lang en|ar] [--width 390]"); process.exit(2); }
const appDir = path.resolve(option("--app-dir", path.join(here, "../../../code/clinic-int/aleef-clinic")));

const base = JSON.parse(fs.readFileSync(path.join(tools, "apps/aleef-clinic.suite.json"), "utf8"));
const out = path.resolve(option("--out", path.join(os.tmpdir(), "clinic-" + (id ?? "all") + "-" + Date.now())));
fs.mkdirSync(out, { recursive: true });
const config = path.join(out, "suite.json");
const fake = { cmd: ["node", "--import", pathToFileURL(path.join(here, "../fake/hook.mjs")).href, path.join(here, "../../../preview/fake-supabase.mjs"), "clinic", "{port}"], health: base.fake.health };
fs.writeFileSync(config, JSON.stringify({ ...base, fake, flows: path.join(here, "index.mjs"), routes: [] }));

const run = spawnSync(process.execPath, [
  path.join(tools, "suite/run.mjs"), "--app", config,
  "--dist", option("--dist", path.join(appDir, "dist-e2e")),
  "--fake-port", option("--fake-port", "9100"),
  "--root", path.dirname(appDir),
  "--driver", option("--driver", "cdp"),
  "--tier", "flows", ...(id ? ["--only", id] : []), "--lang", option("--lang", "en"), "--width", option("--width", "390"), "--out", out, "--limit-min", id ? "8" : "60",
], { stdio: "inherit", timeout: id ? 540000 : 3660000, env: { ...process.env, CLINIC_APP_SRC: path.join(appDir, "src"), CLINIC_PLANT: argv.includes("--plant") ? id ?? "all" : "" } });
process.exit(run.status ?? 3);
