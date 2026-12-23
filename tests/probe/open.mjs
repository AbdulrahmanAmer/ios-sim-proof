import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [url, out] = process.argv.slice(2);
const entry = pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR, "node_modules/playwright/index.mjs")).href;
const { webkit } = await import(entry);
const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
let taken = 0;
const picture = (name) => page.screenshot({ path: path.join(out, "pictures", name + ".png") }).catch(() => {});
page.on("console", (message) => {
  if (!message.text().startsWith("PROBE ") || !message.text().includes('"type":"pointerdown"')) return;
  const n = ++taken;
  picture(n + "-before");
  setTimeout(() => picture(n + "-after"), 700);
});
page.on("console", (message) => fs.appendFileSync(path.join(out, "console.log"), message.type() + " " + message.text() + "\n"));
await page.goto(url);
