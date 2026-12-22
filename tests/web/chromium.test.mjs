import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "chromium-driver-"));
fs.copyFileSync(path.join(here, "chromium.mjs"), path.join(folder, "chromium.mjs"));
fs.writeFileSync(path.join(folder, "cdp-edge.mjs"), "export const attach = null; export const launch = async (options) => ({ pid: options.pid, exe: options.exe, close: async () => {} });");
const driver = await import(pathToFileURL(path.join(folder, "chromium.mjs")).href);
after(() => fs.rmSync(folder, { recursive: true, force: true }));

test("the named browser is started and its process is stopped by id on close", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  const ended = new Promise((resolve) => child.on("exit", () => resolve(true)));
  process.env.SUITE_BROWSER = "/usr/bin/google-chrome";
  const browser = await driver.launch({ pid: child.pid });
  assert.equal(browser.exe, "/usr/bin/google-chrome");
  await browser.close();
  assert.equal(await Promise.race([ended, new Promise((resolve) => setTimeout(() => resolve(false), 5000).unref())]), true);
});

test("without a named browser nothing is started", async () => {
  delete process.env.SUITE_BROWSER;
  await assert.rejects(driver.launch({ pid: 0 }), /SUITE_BROWSER/);
});

test("the driver loads beside the browser protocol file under the names the lane gives them", async () => {
  const real = fs.mkdtempSync(path.join(os.tmpdir(), "chromium-real-"));
  fs.copyFileSync(path.join(here, "chromium.mjs"), path.join(real, "cdp.mjs"));
  fs.copyFileSync(path.join(here, "edge.mjs"), path.join(real, "cdp-edge.mjs"));
  const loaded = await import(pathToFileURL(path.join(real, "cdp.mjs")).href);
  assert.equal(typeof loaded.attach, "function");
  fs.rmSync(real, { recursive: true, force: true });
});
