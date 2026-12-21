const PERSONAS = new URL("./fake-personas.mjs", import.meta.url).href;
const SEED = new URL("./fake-seed.mjs", import.meta.url).href;
export async function resolve(specifier, context, next) {
  const r = await next(specifier, context);
  if (/\/preview\/devbar\/personas\.mjs$/.test(r.url)) return { ...r, url: PERSONAS, shortCircuit: true };
  if (/\/preview\/seeds\/live\.mjs$/.test(r.url)) return { ...r, url: SEED, shortCircuit: true };
  return r;
}
