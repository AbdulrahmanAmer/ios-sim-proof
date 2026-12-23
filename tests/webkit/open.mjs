import path from "node:path";
import { pathToFileURL } from "node:url";

const [url, width] = process.argv.slice(2);
const entry = pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR, "node_modules/playwright/index.mjs")).href;
const { webkit } = await import(entry);
const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: Number(width), height: 844 } });
const page = await context.newPage();
await page.goto(url);
