import { extraPersonas } from "./personas.mjs";
const originalUrl = new URL("../../../../preview/devbar/personas.mjs?orig", import.meta.url).href;
const { personasFor: original } = await import(originalUrl);
export function personasFor(app, seed) {
  const list = original(app, seed);
  return app === "live" ? [...list, ...extraPersonas(seed)] : list;
}
