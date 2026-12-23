import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { browserFor } from "../ios-lane.mjs";
import { runLane } from "../lane.mjs";

const [lane, lang, what] = process.argv.slice(2);
const RUN = "tests/style/swarm/tools/suite/run.mjs";
const bundleId = "com.aleefapp.clinicsapp";
const home = path.resolve("tests/clinic");
const out = path.resolve("proof", ["clinic", lane, lang, what].join("-"));
fs.mkdirSync(path.join(out, "pictures"), { recursive: true });

if (lane === "start") {
  const served = spawn(process.execPath, ["--import", pathToFileURL(path.join(home, "style/clinic/fake/hook.mjs")).href, path.join(home, "preview/fake-supabase.mjs"), "clinic", "9100"], { stdio: "ignore" });
  const sim = (...args) => spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8", timeout: 60000 });
  for (const appearance of ["light", "dark"]) {
    sim("ui", process.env.SIM_UDID, "appearance", appearance);
    sim("terminate", process.env.SIM_UDID, bundleId);
    const launched = sim("launch", process.env.SIM_UDID, bundleId);
    const began = Date.now();
    for (const at of [500, 1500, 3000, 6000, 12000]) {
      await new Promise((r) => setTimeout(r, Math.max(0, began + at - Date.now())));
      sim("io", process.env.SIM_UDID, "screenshot", path.join(out, "pictures", appearance + "-" + at + "ms.png"));
    }
    console.log("start " + appearance + ": launch " + launched.status + ", pictures at 0.5 to 12 s");
  }
  served.kill();
  process.exit(0);
}

const base = JSON.parse(fs.readFileSync(path.join(home, "style/swarm/tools/apps/aleef-clinic.suite.json"), "utf8"));
const flows = what === "probe" ? path.resolve("tests/clinic-ios/probe.flows.mjs") : path.join(home, "style/clinic/flows/index.mjs");
const fake = { cmd: ["node", "--import", pathToFileURL(path.join(home, "style/clinic/fake/hook.mjs")).href, path.join(home, "preview/fake-supabase.mjs"), "clinic", "{port}"], health: base.fake.health };
const config = path.join(out, "suite.json");
fs.writeFileSync(config, JSON.stringify({ ...base, fake, flows, routes: [] }));

process.env.SUITE_AGENT_URL = "http://127.0.0.1:9102/suite-agent.js";
process.env.CLINIC_APP_SRC = path.join(home, "app/src");
const args = ["--app", config, "--dist", "shell/clinic/www", "--root", home, "--fake-port", "9100", "--site-port", "9101", "--tier", "flows", "--lang", lang, "--width", "390", "--limit-min", "35",
  ...browserFor(lane, { udid: process.env.SIM_UDID, bundleId })];
const { verdict, failedFirst, reruns } = runLane({ runScript: RUN, args, out, limitMs: 40 * 60000 });
console.log(path.basename(out) + ": " + verdict + (failedFirst?.length ? "; red at first: " + failedFirst.join(", ") + "; alone " + JSON.stringify(reruns) : ""));
process.exit(verdict === "GREEN" ? 0 : 1);
