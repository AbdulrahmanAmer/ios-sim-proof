import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";

const ROWS = {
  safari: ["BACK", "F13", "F9", "F7", "F8", "/payments/paymob/return?orderRef=PAID-membership_solo_1797813170690_b1gboo", "/owner/pets, the pets read fails", "/owner/network, the clinics read fails", "/owner, the pets read fails"],
  webkit: ["F7", "F8", "/payments/paymob/return?orderRef=PAID-membership_solo_1797813170690_b1gboo", "/owner/pets, the pets read fails", "/owner/network, the clinics read fails", "/owner, the pets read fails"],
};
const VARIANTS = { safari: ["asis", "fixed"], webkit: ["asis"] };
const PICK = { safari: (row, variant) => (["F7", "F8"].includes(row) || row.startsWith("/payments") ? variant === "fixed" : true), webkit: () => true };
const DRIVER = "tests/style/swarm/tools/suite/drivers/webdriver.mjs";

const replaceOnce = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error("probe: the driver does not hold exactly one " + JSON.stringify(from));
  return text.replace(from, () => to);
};

const CLICK = 'click: async (css) => { await raw(SCROLL_TO_CENTRE, [css], 15000); const el = await find(wire, css); await wire.call("POST", wire.s("/element/" + el + "/click"), {}, 15000); },';
const PICTURE = 'const shoot = async (when) => { const b64 = await wire.call("GET", wire.s("/screenshot"), undefined, 30000); const n = (globalThis.probeShots = (globalThis.probeShots ?? 0) + 1); fs.writeFileSync(path.join(process.env.PROBE_OUT, "pictures", n + "-" + when + ".png"), Buffer.from(b64, "base64")); };';
const WAIT_FOR_IT = 'for (const until = Date.now() + 15000; ;) { try { await find(wire, css); break; } catch (e) { if (Date.now() > until) throw e; await sleep(200); } }';

const clickWith = (first) => 'click: async (css) => { ' + PICTURE + ' ' + first + ' await raw(SCROLL_TO_CENTRE, [css], 15000); const el = await find(wire, css); await shoot("before"); await wire.call("POST", wire.s("/element/" + el + "/click"), {}, 15000); await sleep(700); await shoot("after"); },';

export const asIs = (driver) => replaceOnce(driver, CLICK, clickWith(""));

export const waiting = (driver) => [
  [CLICK, clickWith(WAIT_FOR_IT)],
  ["settle: async (ms = 15000, quietMs = 700) => {", "settle: async (ms = 15000, quietMs = 700, ready = null) => {"],
  ['if (st && st.ready === "complete") {', 'if (st && st.ready === "complete" && (!ready || (await ev("!!(" + ready + ")", 5000).catch(() => false)))) {'],
].reduce((text, [from, to]) => replaceOnce(text, from, to), driver);

async function one(browser, row, variant, index) {
  const out = path.resolve("proof", [browser, index, variant].join("-"));
  fs.mkdirSync(path.join(out, "pictures"), { recursive: true });
  const original = fs.readFileSync(DRIVER, "utf8").replace(/\r\n/g, "\n");
  if (browser === "safari") fs.writeFileSync(DRIVER, variant === "fixed" ? waiting(original) : asIs(original));
  const events = fs.openSync(path.join(out, "events.jsonl"), "a");
  const collector = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => { if (body) fs.writeSync(events, body + "\n"); res.writeHead(204, { "access-control-allow-origin": "*" }); res.end(); });
  });
  await new Promise((resolve) => collector.listen(9109, "127.0.0.1", resolve));
  let calls = [];
  const poll = setInterval(() => fetch("http://127.0.0.1:9100/__log", { signal: AbortSignal.timeout(400) }).then((r) => r.json()).then((l) => { calls = l; }).catch(() => {}), 500);
  const open = [process.execPath, "tests/probe/open.mjs", "http://127.0.0.1:9101/suite-agent.html", out];
  const driver = browser === "safari"
    ? ["--driver", "webdriver", "--wd-url", "http://127.0.0.1:4444", "--wd-caps", JSON.stringify({ browserName: "safari" })]
    : ["--driver", "inpage", "--wd-caps", JSON.stringify({ port: 9102, helloMs: 90000, start: [open, open] })];
  const args = ["tests/style/swarm/tools/suite/run.mjs", "--app", "tests/style/swarm/tools/apps/aleef-user-app.suite.json", "--tier", "T0", "--only", row,
    "--root", "tests/app", "--dist", "probe-www", "--lang", "en", "--width", "390", "--fake-port", "9100", "--site-port", "9101", "--limit-min", "6", ...driver, "--out", out];
  const log = fs.openSync(path.join(out, "run.log"), "a");
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ["ignore", log, log], env: { ...process.env, PROBE_OUT: out, SUITE_AGENT_URL: browser === "safari" ? "" : "http://127.0.0.1:9102/suite-agent.js" } });
    const limit = setTimeout(() => child.kill("SIGKILL"), 7 * 60000);
    child.on("exit", (status) => { clearTimeout(limit); resolve(status); });
  });
  clearInterval(poll);
  collector.close();
  collector.closeAllConnections();
  fs.closeSync(events);
  fs.writeFileSync(path.join(out, "calls.json"), JSON.stringify(calls, null, 1) + "\n");
  if (browser === "safari") fs.writeFileSync(DRIVER, original);
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8")).rows; } catch {}
  const red = rows.filter((r) => !r.ok && !r.tag && r.assertion !== "G6").map((r) => r.assertion + ": " + String(r.detail).replace(/\s+/g, " ").slice(0, 200));
  console.log("PROBE-RESULT " + browser + " | " + row + " | " + variant + " | exit " + code + " | rows " + rows.length + " | " + (rows.length ? red.join(" ;; ") || "green" : "NOT RUN"));
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("probe/run.mjs");
if (isMain) {
  const browser = process.argv[2];
  fs.cpSync("www", "probe-www", { recursive: true });
  fs.copyFileSync("tests/probe/rec.js", "probe-www/probe-rec.js");
  const index = fs.readFileSync("probe-www/index.html", "utf8");
  fs.writeFileSync("probe-www/index.html", replaceOnce(index, "<head>", '<head>\n    <script src="/probe-rec.js"></script>'));
  let n = 0;
  for (const row of ROWS[browser]) {
    n++;
    for (const variant of VARIANTS[browser].filter((v) => PICK[browser](row, v))) await one(browser, row, variant, n);
  }
}
