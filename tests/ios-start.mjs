#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startUpstream } from "./style/swarm/tools/suite/fake.mjs";
import { client } from "./prompts.mjs";

const CONFIG = "tests/style/swarm/tools/apps/aleef-user-app.ios-app.suite.json";
const FAKE_PORT = 9100;
const HOME_PAGES = 4;
const BEFORE_TAP_MS = 1500;
const AFTER_TAP_MS = 9000;
const SMALLEST_VIDEO = 20000;
const APPEARANCES = ["light", "dark"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function findIcon(session, name, pages = HOME_PAGES) {
  await session.home();
  for (let page = 1; page <= pages; page++) {
    await sleep(1200);
    const icon = await session.visibleIcon(name);
    if (icon) return { icon, page };
    await session.nextPage();
  }
  throw new Error("no icon named '" + name + "' on " + pages + " home screen pages");
}

export async function record({ command, file, during, startMs = 20000 }) {
  const child = spawn(command[0], [...command.slice(1), file], { stdio: ["ignore", "pipe", "pipe"] });
  const ended = new Promise((resolve) => child.once("exit", resolve));
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => { said += d; });
  try {
    for (const until = Date.now() + startMs; !/recording started/i.test(said); await sleep(50)) {
      if (child.exitCode !== null || Date.now() > until) throw new Error("the recording did not start: " + said.trim());
    }
    await during(Date.now());
  } finally {
    child.kill("SIGINT");
    await Promise.race([ended, sleep(20000)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  if (!fs.existsSync(file) || fs.statSync(file).size < SMALLEST_VIDEO) throw new Error("the recording is empty: " + file);
}

export async function recordStarts({ session, simctl, udid, bundleId, appName, out }) {
  fs.mkdirSync(out, { recursive: true });
  const starts = [];
  for (const appearance of APPEARANCES) {
    simctl("ui", udid, "appearance", appearance);
    simctl("terminate", udid, bundleId);
    const { icon, page } = await findIcon(session, appName);
    await session.picture(path.join(out, "home-screen-" + appearance + ".png"));
    const file = path.join(out, "start-" + appearance + ".mp4");
    let tappedAtMs;
    await record({
      command: ["xcrun", "simctl", "io", udid, "recordVideo", "--codec", "h264", "--force"], file,
      during: async (startedAt) => {
        await sleep(BEFORE_TAP_MS);
        tappedAtMs = Date.now() - startedAt;
        await session.tap(icon);
        await sleep(AFTER_TAP_MS);
      },
    });
    await session.picture(path.join(out, "first-page-" + appearance + ".png"));
    starts.push({ appearance, homePage: page, tappedAtMs, video: path.basename(file), bytes: fs.statSync(file).size });
  }
  simctl("ui", udid, "appearance", "light");
  simctl("terminate", udid, bundleId);
  return starts;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const { SIM_UDID: udid, BUNDLE_ID: bundleId, APPIUM_PORT } = process.env;
  const out = path.resolve(process.argv[2]);
  const { appName } = JSON.parse(fs.readFileSync("shell/capacitor.config.json", "utf8"));
  const simctl = (...args) => {
    const r = spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8", timeout: 60000 });
    if (r.status !== 0 && args[0] !== "terminate") console.log("simctl " + args.join(" ") + ": " + r.stderr.trim());
  };
  const fake = await startUpstream({ cmd: JSON.parse(fs.readFileSync(CONFIG, "utf8")).fake.cmd, port: FAKE_PORT });
  let session;
  try {
    session = await client("http://127.0.0.1:" + APPIUM_PORT).begin(udid);
    const starts = await recordStarts({ session, simctl, udid, bundleId, appName, out });
    fs.writeFileSync(path.join(out, "starts.json"), JSON.stringify(starts, null, 2) + "\n");
    for (const s of starts) console.log("start " + s.appearance + ": recorded, icon on home page " + s.homePage + ", tapped at " + s.tappedAtMs + " ms, " + s.bytes + " bytes");
  } finally {
    await session?.end().catch(() => {});
    await fake.close();
  }
}
