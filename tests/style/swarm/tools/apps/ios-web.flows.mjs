import { flows as web } from "./aleef-user-app.flows.mjs";
import { extra } from "./ios-extra.flows.mjs";

export const flows = [...web, ...extra];
