import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const APP_SRC = process.env.CLINIC_APP_SRC ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../code/clinic-read/aleef-clinic/src");

const flatten = (node, prefix = "") => Object.fromEntries(Object.entries(node).flatMap(([key, value]) => value && typeof value === "object" ? Object.entries(flatten(value, prefix + key + ".")) : [[prefix + key, value]]));
const read = (file) => (fs.existsSync(file) ? flatten(JSON.parse(fs.readFileSync(file, "utf8"))) : {});

export function loadWords(lang, src = APP_SRC) {
  const features = path.join(src, "features");
  const own = fs.existsSync(features) ? fs.readdirSync(features).sort().map((feature) => path.join(features, feature, "locales", lang + ".json")) : [];
  const files = [path.join(src, "locales", lang, "common.json"), path.join(src, "shared/i18n", "common." + lang + ".json"), path.join(src, "app/locales", lang + ".json"), ...own];
  const words = Object.assign({}, ...files.map(read));
  if (!Object.keys(words).length) throw new Error("words: none for '" + lang + "' under " + src);
  return words;
}
