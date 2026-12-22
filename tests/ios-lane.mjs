#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runLane } from "./lane.mjs";
import { ANSWER_FILE } from "./prompts.mjs";

const RUN = "tests/style/swarm/tools/suite/run.mjs";
const APPS = "tests/style/swarm/tools/apps/";
const CONFIG = { web: APPS + "aleef-user-app.suite.json", app: APPS + "aleef-user-app.ios-app.suite.json", location: APPS + "aleef-user-app.ios-location.suite.json", cutout: APPS + "aleef-user-app.ios-cutout.suite.json" };
const PORTS = { fake: 9100, site: 9101, agent: 9102, safaridriver: 4444 };
const LIMIT_MIN = { first: 40, rerun: 40 };
const CODE = { GREEN: 0, RED: 1, BROKEN: 2, FLAKY: 4 };

export const LANES = ["safari", "mobile-safari", "app", "app-planted", "app-screens", "app-location", "app-cutout", "app-start"];
export const xcrun = () => (process.env.IOS_XCRUN ? JSON.parse(process.env.IOS_XCRUN) : ["xcrun"]);

const LOCATION_STATES = [
  { state: "asked-allow", privacy: "reset", answer: "yes", expect: "granted" },
  { state: "asked-refuse", privacy: "reset", answer: "no", expect: "denied" },
  { state: "granted", privacy: "grant", answer: "no", expect: "granted" },
  { state: "denied", privacy: "revoke", answer: "no", expect: "denied" },
];

export function locationPromptFaults(state, prompts, appName) {
  const asked = prompts.filter((p) => p.event === "prompt" && /location/i.test(p.text));
  const said = JSON.stringify(asked.map((p) => p.text.split("\n")[0] + " -> " + p.pressed));
  if (!state.startsWith("asked-")) return asked.length ? ["location was already decided and the phone asked again: " + said] : [];
  const faults = [];
  if (asked.length !== 1) faults.push("wanted one location prompt, saw " + asked.length + ": " + said);
  if (asked.some((p) => !p.text.includes(appName) || /localhost|website/i.test(p.text))) faults.push("the prompt does not speak for " + appName + ": " + said);
  return faults;
}

export function browserFor(lane, { udid, bundleId }) {
  if (lane === "safari") return ["--driver", "webdriver", "--wd-url", "http://127.0.0.1:" + PORTS.safaridriver, "--wd-caps", JSON.stringify({ browserName: "safari" })];
  const simctl = (...args) => [...xcrun(), "simctl", ...args];
  const page = simctl("openurl", udid, "http://127.0.0.1:" + PORTS.site + "/suite-agent.html");
  const start = lane === "mobile-safari" ? [page, page] : [simctl("launch", "--console-pty", "--terminate-running-process", udid, bundleId), simctl("launch", "--terminate-running-process", udid, bundleId)];
  return ["--driver", "inpage", "--wd-caps", JSON.stringify({ port: PORTS.agent, helloMs: 90000, start, shot: simctl("io", udid, "screenshot", "{file}") })];
}

export function suiteArgs(lane, { lang, tier, udid, bundleId, extra = [] }) {
  const config = lane === "app-location" || lane === "app-screens" ? CONFIG.location : lane === "app-cutout" ? CONFIG.cutout : lane.startsWith("app") ? CONFIG.app : CONFIG.web;
  return ["--app", config, "--tier", tier, "--root", "tests/app", "--dist", "www", "--lang", lang, "--width", "390",
    "--fake-port", String(PORTS.fake), "--site-port", String(PORTS.site), "--tag-lane", [lane, lang, tier].join("-"), "--limit-min", String(LIMIT_MIN.first),
    ...browserFor(lane, { udid, bundleId }), ...extra];
}

export function plantedVerdict({ code, results, log }) {
  const red = (results?.rows ?? []).filter((r) => !r.ok && !r.tag && r.route === "/owner/network" && r.assertion !== "RUN").map((r) => r.assertion);
  const fired = Number(log.match(/fired (\d+) time/)?.[1] ?? 0);
  return { seen: code === 1 && red.length > 0 && fired > 0, red, fired };
}

function planted(args, out) {
  const r = spawnSync(process.execPath, [RUN, ...args, "--only", "/owner/network", "--fault", "/rest/v1/clinics=500", "--out", out], { encoding: "utf8", timeout: 15 * 60000, maxBuffer: 64 * 1024 * 1024 });
  const log = String(r.stdout ?? "") + String(r.stderr ?? "");
  fs.writeFileSync(path.join(out, "run.log"), log);
  let results = null;
  try { results = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8")); } catch {}
  const verdict = plantedVerdict({ code: r.status, results, log });
  console.log("planted: " + (verdict.seen ? "red as planted" : "NOT red") + " (exit " + r.status + ", red " + (verdict.red.join(",") || "none") + ", fault fired " + verdict.fired + ")");
  return verdict.seen ? "GREEN" : "RED";
}

export function runIosLane({ lane, lang, tier, sha, udid = null, bundleId, cairo, proof = "proof" }) {
  const id = [lane, lang, tier].join("-"), out = path.resolve(proof, id);
  fs.mkdirSync(out, { recursive: true });
  const simctl = (...args) => { const [bin, ...rest] = xcrun(); return spawnSync(bin, [...rest, "simctl", ...args], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 }); };
  process.env.SUITE_AGENT_URL = lane === "safari" ? "" : "http://127.0.0.1:" + PORTS.agent + "/suite-agent.js";
  process.env.SUITE_CUTOUT = "on";
  const args = suiteArgs(lane, { lang, tier, udid, bundleId });
  const one = (dir) => {
    const { verdict, failedFirst, reruns } = runLane({ runScript: RUN, args, out: dir, limitMs: (LIMIT_MIN.first + LIMIT_MIN.rerun) * 60000 });
    console.log(path.basename(dir) + ": " + verdict + (failedFirst?.length ? "; red at first: " + failedFirst.join(", ") + "; re-runs " + JSON.stringify(reruns) : ""));
    return verdict;
  };
  const states = {};
  if (lane === "app-planted") states.planted = planted(args, out);
  else if (lane === "app-start") states.start = spawnSync(process.execPath, ["tests/ios-start.mjs", out], { stdio: "inherit", timeout: 25 * 60000 }).status === 0 ? "GREEN" : "RED";
  else if (lane === "app-location") {
    const appName = JSON.parse(fs.readFileSync("shell/capacitor.config.json", "utf8")).appName;
    const watched = path.join(proof, "prompts"), log = path.join(watched, "prompts.jsonl");
    const entries = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
    fs.mkdirSync(watched, { recursive: true });
    for (const { state, privacy, answer, expect } of LOCATION_STATES) {
      fs.writeFileSync(path.join(watched, ANSWER_FILE), answer);
      const before = entries().length;
      const said = simctl("privacy", udid, privacy, "location", bundleId);
      if (said.status !== 0) console.log("simctl privacy " + privacy + ": " + said.stderr);
      simctl("location", udid, "set", cairo);
      process.env.LOC_EXPECT = expect;
      states[state] = one(path.join(out, state));
      const faults = locationPromptFaults(state, entries().slice(before), appName);
      for (const fault of faults) console.log(state + ": RED " + fault);
      if (faults.length) states[state + "-prompt"] = "RED";
    }
    fs.writeFileSync(path.join(watched, ANSWER_FILE), "yes");
  } else states.suite = one(out);
  const worst = ["BROKEN", "RED", "FLAKY", "GREEN"].find((v) => Object.values(states).includes(v));
  if (udid) {
    simctl("io", udid, "screenshot", path.join(out, "native-end.png"));
    if (worst === "BROKEN") fs.writeFileSync(path.join(out, "device.log"), String(simctl("spawn", udid, "log", "show", "--last", "4m", "--style", "compact", "--predicate", 'process == "App" OR process CONTAINS "WebKit"').stdout ?? "").slice(-3000000));
  }
  fs.writeFileSync(path.join(out, "lane.json"), JSON.stringify({ sha, lane, lang, tier, verdict: worst, states }, null, 2) + "\n");
  return worst;
}

export function readLanes(proof, wanted) {
  return wanted.map((id) => {
    try { return { id, verdict: JSON.parse(fs.readFileSync(path.join(proof, id, "lane.json"), "utf8")).verdict }; }
    catch { return { id, verdict: "MISSING" }; }
  });
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const [verb, ...rest] = process.argv.slice(2);
  if (verb === "verdict") {
    const lanes = readLanes("proof", rest);
    for (const l of lanes) console.log(l.verdict.padEnd(8) + l.id + (l.verdict === "FLAKY" ? "  (red, then green twice)" : ""));
    process.exitCode = lanes.length && lanes.every((l) => l.verdict === "GREEN" || l.verdict === "FLAKY") ? 0 : 1;
  } else {
    const [lang, tier] = rest;
    if (!LANES.includes(verb) || !lang || !tier) { console.error("usage: ios-lane.mjs <" + LANES.join("|") + "> <en|ar> <tier>  or  ios-lane.mjs verdict <lane-lang-tier>..."); process.exit(2); }
    const { SIM_UDID, BUNDLE_ID, CAIRO, BUILD_SHA } = process.env;
    process.exitCode = CODE[runIosLane({ lane: verb, lang, tier, sha: BUILD_SHA, udid: SIM_UDID || null, bundleId: BUNDLE_ID, cairo: CAIRO })];
  }
}
