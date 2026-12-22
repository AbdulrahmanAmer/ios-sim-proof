#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const NO = [/^don.t allow$/i, /^not now$/i];
const YES = [/^allow while using app$/i, /^allow once$/i, /^allow$/i, /^ok$/i, /^not now$/i];
export const ANSWER_FILE = "answer.txt";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const buttonFor = (answer, buttons) => (answer === "no" ? NO : YES).map((re) => buttons.find((b) => re.test(b.trim()))).find(Boolean) ?? null;

export function client(url) {
  const call = async (method, route, body, ms = 30000) => {
    const r = await fetch(url + route, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const { value } = await r.json();
    if (!r.ok) throw Object.assign(new Error(value?.message ?? "HTTP " + r.status), { code: value?.error });
    return value;
  };
  return {
    begin: async (udid) => {
      const always = { platformName: "iOS", "appium:automationName": "XCUITest", "appium:udid": udid, "appium:noReset": true, "appium:shouldTerminateApp": false, "appium:simulatorStartupTimeout": 600000, "appium:wdaLaunchTimeout": 600000, "appium:newCommandTimeout": 0 };
      const { sessionId } = await call("POST", "/session", { capabilities: { alwaysMatch: always } }, 900000);
      const at = "/session/" + sessionId;
      const alert = (args) => call("POST", at + "/execute/sync", { script: "mobile: alert", args: [args] });
      const run = (script, args) => call("POST", at + "/execute/sync", { script: "mobile: " + script, args: [args] });
      return {
        home: () => run("pressButton", { name: "home" }),
        nextPage: () => run("swipe", { direction: "left" }),
        visibleIcon: async (name) => {
          const found = await call("POST", at + "/elements", { using: "-ios predicate string", value: "type == 'XCUIElementTypeIcon' AND label == '" + name + "' AND visible == 1" });
          return found.length ? call("GET", at + "/element/" + Object.values(found[0])[0] + "/rect") : null;
        },
        tap: ({ x, y, width, height }) => run("tap", { x: x + width / 2, y: y + height / 2 }),
        text: () => call("GET", at + "/alert/text").catch((e) => { if (e.code === "no such alert") return null; throw e; }),
        buttons: () => alert({ action: "getButtons" }),
        press: (buttonLabel) => alert({ action: "accept", buttonLabel }),
        picture: async (file) => fs.writeFileSync(file, Buffer.from(await call("GET", at + "/screenshot"), "base64")),
        end: () => call("DELETE", at),
      };
    },
  };
}

export async function answerPrompts({ session, out, stopped, everyMs = 2500 }) {
  const answer = () => { try { return fs.readFileSync(path.join(out, ANSWER_FILE), "utf8").trim(); } catch { return "yes"; } };
  fs.mkdirSync(out, { recursive: true });
  const log = path.join(out, "prompts.jsonl");
  const note = (entry) => fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
  note({ event: "watching" });
  for (let n = 0; !stopped(); await sleep(everyMs)) {
    try {
      const text = await session.text();
      if (text === null) continue;
      const buttons = await session.buttons();
      const button = buttonFor(answer(), buttons);
      const file = "prompt-" + ++n + ".png";
      await session.picture(path.join(out, file)).catch(() => {});
      note({ event: "prompt", text, buttons, pressed: button, file });
      if (button) await session.press(button);
    } catch (e) { note({ event: "error", message: String(e.message).slice(0, 200) }); }
  }
  note({ event: "stopped" });
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const opt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
  const [url, udid, out] = ["--url", "--udid", "--out"].map(opt);
  if (!url || !udid || !out) { console.error("usage: prompts.mjs --url <appium> --udid <simulator> --out <dir>"); process.exit(2); }
  let ending = false;
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { ending = true; });
  const session = await client(url).begin(udid);
  console.log("prompts: ready");
  await answerPrompts({ session, out, stopped: () => ending });
  await session.end().catch(() => {});
}
