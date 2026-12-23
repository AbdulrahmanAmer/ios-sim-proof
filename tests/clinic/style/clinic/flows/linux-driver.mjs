import { attach, launch as launchBrowser } from "./cdp-edge.mjs";

export { attach };

export async function launch(options) {
  const exe = process.env.SUITE_BROWSER;
  if (!exe) throw new Error("linux-driver: SUITE_BROWSER names no browser");
  const browser = await launchBrowser({ ...options, exe });
  return {
    ...browser,
    close: async () => {
      try { process.kill(browser.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
      await browser.close();
    },
  };
}
