import { newFlows } from "./ios-u3.flows.mjs";
import { flows as web } from "./aleef-user-app.flows.mjs";
import { extra } from "./ios-extra.flows.mjs";

const SHEET = "The shell opens this page in the system browser sheet, and the sheet's way back (a deep link) is not driven here. Web step, not an app red.";
const WEB_ONLY = {
  F1: { ABORT: { match: "nothing to tap for", why: "The app offers no Google sign-in on iOS (offersGoogleSignIn), so the flow ends at the missing button." } },
  F7: { "at-paymob": { match: "provider page shows order null", why: SHEET } },
  F8: { ABORT: { match: "is outside the app", why: SHEET } },
};

export const flows = [...web.map((flow) => ({ ...flow, expectFail: { ...flow.expectFail, ...WEB_ONLY[flow.id] } })), ...extra, ...newFlows];
