import { wrapFlow } from "../suite/flows/wrap.mjs";
import f1 from "./aleef-user-app.flows/f1-signup-refused.mjs";
import f2 from "./aleef-user-app.flows/f2-onboarding.mjs";
import f3 from "./aleef-user-app.flows/f3-add-pet.mjs";
import f4 from "./aleef-user-app.flows/f4-id-card.mjs";
import f5 from "./aleef-user-app.flows/f5-vaccinations.mjs";
import f6 from "./aleef-user-app.flows/f6-booking.mjs";
import f7 from "./aleef-user-app.flows/f7-checkout.mjs";
import f8 from "./aleef-user-app.flows/f8-payment-return.mjs";
import f9 from "./aleef-user-app.flows/f9-back.mjs";
import f10 from "./aleef-user-app.flows/f10-sign-out-wipe.mjs";

export { defaults } from "./aleef-user-app.flows/answers.mjs";
export const flows = [f1, f2, f3, f4, f5, f6, f7, f8, f9, f10].map((def) => wrapFlow(def, { appDir: "aleef-user-app" }));
