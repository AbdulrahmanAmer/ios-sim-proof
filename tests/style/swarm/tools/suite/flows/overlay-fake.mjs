#!/usr/bin/env node
import fs from "node:fs";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { startOverlay } from "./overlay.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const split = argv.indexOf("--");
const port = Number(opt("--port"));
const defaultsFile = opt("--defaults");
if (!port || split < 0 || split === argv.length - 1) { console.error("usage: overlay-fake.mjs --defaults <answers.mjs> --port <port> -- <fake command with {inner-port}>"); process.exit(2); }
const innerPort = port + 500;
const LOG = path.join("D:/Temp/aleef-suite", "overlay-fake-" + port + ".log");
fs.mkdirSync(path.dirname(LOG), { recursive: true });
const note = (m) => { try { fs.appendFileSync(LOG, new Date().toISOString() + " " + m + "\n"); } catch {  } };
process.on("uncaughtException", (e) => { note("uncaught: " + (e?.stack ?? e)); process.exit(4); });
process.on("unhandledRejection", (e) => { note("unhandled rejection: " + (e?.stack ?? e)); });
process.on("exit", (code) => note("exit " + code));
note("start, inner fake on " + innerPort);
const inner = argv.slice(split + 1).map((a) => a.replace("{inner-port}", String(innerPort)));
const { defaults } = defaultsFile ? await import(pathToFileURL(path.resolve(defaultsFile)).href) : { defaults: [] };

const sink = fs.openSync(LOG, "a");
const child = spawn(inner[0] === "node" ? process.execPath : inner[0], inner.slice(1), { stdio: ["ignore", sink, sink], windowsHide: true });
child.on("exit", (code) => { note("the inner fake ended (exit " + code + ")"); process.exit(3); });
const origin = "http://127.0.0.1:" + innerPort;
const whenReady = (async () => {
  const until = Date.now() + 40000;
  for (;;) {
    try { const r = await fetch(origin + "/__health", { signal: AbortSignal.timeout(1000) }); if (r.ok) return; } catch {  }
    if (Date.now() > until) { note("the inner fake did not answer /__health in 40 s"); child.kill(); process.exit(3); }
    await new Promise((r) => setTimeout(r, 150));
  }
})();
await startOverlay({ port, upstream: origin, defaults, whenReady });
console.log("overlay-fake: listening on 127.0.0.1:" + port + " in front of " + origin);
