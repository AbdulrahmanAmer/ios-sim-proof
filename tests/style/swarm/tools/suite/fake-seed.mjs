const originalUrl = new URL("../../../../preview/seeds/live.mjs?orig", import.meta.url).href;
const { default: seed } = await import(originalUrl);

export const SCHEMA_VALUES = {
  vaccine_catalog: { schedule_type: { annual: "single_recurring", series: "two_dose_series" } },
  pet_vaccinations: { status: { completed: "active" } },
};

export function withSchemaValues(tables, values = SCHEMA_VALUES) {
  const out = { ...tables };
  for (const [table, columns] of Object.entries(values)) {
    if (!Array.isArray(tables[table])) continue;
    out[table] = tables[table].map((row) => {
      const next = { ...row };
      for (const [column, map] of Object.entries(columns)) if (Object.prototype.hasOwnProperty.call(map, row[column])) next[column] = map[row[column]];
      return next;
    });
  }
  return out;
}

export default { ...seed, tables: withSchemaValues(seed.tables) };
