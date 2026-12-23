import os from "node:os";

export const MIN_FREE_MB = 400;
export const MAX_CPU_BUSY_PERCENT = 95;
const CPU_SAMPLE_MS = 400;

const cpuTimes = () => os.cpus().reduce((sum, cpu) => ({ idle: sum.idle + cpu.times.idle, total: sum.total + cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle }), { idle: 0, total: 0 });

export async function machineState(sampleMs = CPU_SAMPLE_MS) {
  const before = cpuTimes();
  await new Promise((resolve) => setTimeout(resolve, sampleMs));
  const after = cpuTimes();
  const total = after.total - before.total;
  const cpuBusyPercent = total > 0 ? Math.round(100 * (1 - (after.idle - before.idle) / total)) : 0;
  return { freeMb: Math.round(os.freemem() / 1048576), cpuBusyPercent };
}

export function saturated({ freeMb, cpuBusyPercent }, { minFreeMb = MIN_FREE_MB, maxCpuBusyPercent = MAX_CPU_BUSY_PERCENT } = {}) {
  const reasons = [];
  if (freeMb < minFreeMb) reasons.push(freeMb + " MB free (floor " + minFreeMb + ")");
  if (cpuBusyPercent >= maxCpuBusyPercent) reasons.push("CPU " + cpuBusyPercent + " % busy (limit " + maxCpuBusyPercent + ")");
  return reasons;
}

export function settleVerdict({ settled, limitSec, readyRule = null, state, limits }) {
  if (settled) return null;
  const waited = "not settled after " + limitSec + " s (requests, DOM changes" + (readyRule ? ", or the app's ready rule: " + readyRule : "") + ")";
  const reasons = saturated(state, limits);
  if (reasons.length) return { id: "MACHINE", ok: false, judged: false, detail: "this row could not be judged: " + waited + " while the machine was saturated: " + reasons.join(", ") };
  return { id: "SETTLE", ok: false, judged: true, detail: waited + "; the machine was not saturated (" + state.freeMb + " MB free, CPU " + state.cpuBusyPercent + " % busy)" };
}
