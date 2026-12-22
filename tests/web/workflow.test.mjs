import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const workflow = fs.readFileSync(new URL("../../.github/workflows/web.yml", import.meta.url), "utf8").replace(/\r/g, "");

test("a step that reads an exit code does not stop at the first failing command", () => {
  const readers = workflow.split(/\n      - name: /).filter((step) => step.includes("code=$?"));
  assert.equal(readers.length, 2);
  for (const step of readers) assert.match(step, /run: \|\n\s+set \+e/, step.split("\n")[0]);
});
