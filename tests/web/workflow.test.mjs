import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const workflow = fs.readFileSync(new URL("../../.github/workflows/web.yml", import.meta.url), "utf8").replace(/\r/g, "");

test("a step that reads an exit code does not stop at the first failing command", () => {
  const readers = workflow.split(/\n      - name: /).filter((step) => step.includes("code=$?"));
  assert.equal(readers.length, 2);
  for (const step of readers) assert.match(step, /run: \|\n\s+set \+e/, step.split("\n")[0]);
});

test("every row starts on a clean device: the suite clears it only under the driver name cdp", () => {
  assert.equal(workflow.split("--driver cdp").length - 1, 2);
  assert.match(workflow, /cp tests\/web\/chromium\.mjs "\$SUITE\/drivers\/cdp\.mjs"/);
  const runner = fs.readFileSync(new URL("run.mjs", import.meta.url), "utf8");
  assert.equal(runner.split('if (driverName === "cdp") await page.send("Storage.clearDataForOrigin"').length - 1, 2);
});

test("the lane runs on Cairo time", () => {
  assert.match(workflow, /\n    env:\n(?:      .*\n)*?      TZ: Africa\/Cairo\n/);
});
