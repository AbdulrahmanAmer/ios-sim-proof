export async function twice(start, { wait = 3000, log = console.log } = {}) {
  try {
    return await start();
  } catch (error) {
    log("the browser did not start, second try: " + error.message);
    await new Promise((done) => setTimeout(done, wait));
    return start();
  }
}
