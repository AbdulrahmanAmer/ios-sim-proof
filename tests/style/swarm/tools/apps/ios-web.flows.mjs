import { flows as web } from "./aleef-user-app.flows.mjs";
import { extra } from "./ios-extra.flows.mjs";

const KNOWN = {
  LEGAL: { "language-kept-to-the-next-page": { match: '"lang":"en"', lang: "ar", why: "D-AR-2: on the web the link between the legal pages has no ?lang, so an Arabic reader gets the English page." } },
};

export const flows = [...web, ...extra.map((flow) => ({ ...flow, expectFail: KNOWN[flow.id] }))];
