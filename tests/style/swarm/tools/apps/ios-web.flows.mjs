import { newFlows } from "./ios-u3.flows.mjs";
const DESKTOP_SAFARI = {"F3":{"ABORT":{"match":"made no JPEG from a canvas","why":"The desktop Safari of the macOS runner makes no JPEG from a canvas, so the flow cannot make its test photo. The same step runs in the iPhone app and Mobile Safari."}},"F4":{"flip-qr":{"match":"qr not readable in this browser","why":"The desktop Safari of the macOS runner cannot read a canvas. The same check runs in the iPhone app and Mobile Safari."}}};
const onDesktopSafari = () => String(process.argv[process.argv.indexOf("--tag-lane") + 1] ?? "").startsWith("safari-");
const limited = (flow) => (onDesktopSafari() ? { ...flow, expectFail: { ...flow.expectFail, ...DESKTOP_SAFARI[flow.id] } } : flow);
import { flows as web } from "./aleef-user-app.flows.mjs";
import { extra } from "./ios-extra.flows.mjs";

export const flows = [...web.map(limited), ...extra, ...newFlows];
