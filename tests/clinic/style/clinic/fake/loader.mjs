const REPLACED = [[/\/preview\/devbar\/personas\.mjs$/, './personas.mjs'], [/\/preview\/seeds\/clinic\.mjs$/, './seed.mjs']];

export async function resolve(specifier, context, next) {
  const found = await next(specifier, context);
  const swap = REPLACED.find(([pattern]) => pattern.test(found.url));
  return swap ? { ...found, url: new URL(swap[1], import.meta.url).href, shortCircuit: true } : found;
}
