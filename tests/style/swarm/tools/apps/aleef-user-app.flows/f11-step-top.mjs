import { C1, HOURS, bookingDay } from "./f6-booking.mjs";

const PAGE = { keys: "form", heading: ".pl-head h2", box: "document.scrollingElement" };
const DIALOG = { keys: "[role=dialog]", heading: "[role=dialog] h3", box: "document.querySelector('[role=dialog] h3').parentElement" };
const UNDER_LAST_KEY = 16 + 96;
const TIME = "14:00";

async function move(c, place, id, press, title) {
  const at = JSON.stringify(place.heading), wanted = JSON.stringify(title);
  await c.page.eval("(() => { const box = () => " + place.box + "; box().scrollTop = box().scrollHeight; const frames = window.__stepFrames = []; cancelAnimationFrame(window.__stepLook);" +
    "const look = () => { const h = document.querySelector(" + at + "); if (h) frames.push([h.textContent.trim(), Math.round(box().scrollTop)]); window.__stepLook = requestAnimationFrame(look); }; look(); })()");
  await c.sleep(150);
  await c.tap(press, { within: place.keys });
  c.need(id + "-shown", await c.waitFor("document.querySelector(" + at + ")?.textContent.trim() === " + wanted), "the step '" + title + "' did not come");
  await c.sleep(400);
  const r = await c.page.eval("(() => { cancelAnimationFrame(window.__stepLook); const h = document.querySelector(" + at + "), box = " + place.box + ", b = h.getBoundingClientRect(), last = [...document.querySelectorAll('form button')].pop();" +
    "return { y: Math.round(box.scrollTop), inView: b.top >= 0 && b.bottom <= innerHeight, focus: document.activeElement === h," +
    "painted: Math.max(0, ...window.__stepFrames.filter(([t]) => t === " + wanted + ").map(([, y]) => y)), from: window.__stepFrames.filter(([t]) => t !== " + wanted + ").pop()?.[1] ?? 0," +
    "long: document.documentElement.scrollHeight, screen: innerHeight, lastKey: last ? Math.round(last.getBoundingClientRect().bottom + scrollY) : 0 }; })()");
  c.check(id + "-at-top", r.y === 0 && r.inView && r.focus && r.painted === 0, "left at " + r.from + ", now at " + r.y + ", heading in view " + r.inView + ", focus on the heading " + r.focus + ", painted at " + r.painted);
  return r;
}

export default {
  id: "F11", title: "each step starts at its top", persona: "dina", lane: "w4",
  allowConsole: ["Supabase bookAppointment error", "Mutation error"],
  mutations: { "booking-refused": { late: true, answers: [{ match: "/rest/v1/rpc/book_appointment", method: "POST", status: 409, body: { code: "23505", message: "duplicate key value" } }] } },
  async run(c) {
    const next = c.t("add_pet_continue"), back = c.t("onboarding_back");
    const stage = ["meet", "about", "colors_age", "done"].map((k) => c.t("add_pet_stage_" + k));
    const name = (row) => (c.lang === "ar" ? row.ar : row.en);
    await c.open("/owner/pets/new");
    c.need("wizard-opens", await c.waitFor("document.querySelectorAll('button[aria-pressed]').length > 1"), "the add-pet wizard did not open: " + (await c.text()).slice(0, 120));
    await c.page.viewport(c.width, 508);
    await c.fill("pet-name", "Kiwi");
    await c.tap(name({ en: "Bird", ar: "طائر" }));
    const steps = [await move(c, PAGE, "wizard-2-keyboard-open", next, stage[1])];
    await c.page.viewport(c.width, 844);
    await c.sleep(300);
    const after = await c.page.eval("Math.round(scrollY)");
    c.check("wizard-2-keyboard-closed", after === 0, "with the keyboard gone the page stands at " + after);
    await c.page.click("[role=combobox]");
    await c.tap("Cockatiel", { any: true });
    await c.tap(c.t("gender_unknown"));
    steps.push(await move(c, PAGE, "wizard-3", next, stage[2]));
    await c.tap("Yellow");
    await c.setValue("#pet-dob", "2025-01-20");
    steps.push(await move(c, PAGE, "wizard-4", next, stage[3]));
    steps.push(await move(c, PAGE, "wizard-back-3", back, stage[2]));
    steps.push(await move(c, PAGE, "wizard-back-2", back, stage[1]));
    steps.push(await move(c, PAGE, "wizard-back-1", back, stage[0]));
    c.check("wizard-was-scrolled", steps.some((r) => r.from > 0), "no step was left below its top, so this flow proves nothing: " + steps.map((r) => r.from).join(", "));
    const empty = steps.slice(1).map((r) => (r.long <= r.screen ? 0 : r.long - r.lastKey - UNDER_LAST_KEY));
    c.check("no-empty-length", empty.every((px) => px <= 1), "empty px under the last key, steps 3, 4, 3, 2, 1: " + empty.join(", "));

    await c.patch("clinics?id=eq." + C1, { working_hours: JSON.stringify(HOURS) });
    const day = String(bookingDay().getDate()), inside = { within: "[role=dialog]" };
    const go = c.t("continue_button"), before = c.t("back_button");
    await c.open("/owner/network/" + C1);
    await c.waitText(c.t("book_appointment"));
    await c.tap(c.t("book_appointment"));
    c.need("dialog-opens", await c.waitText(c.t("select_service")), "the booking dialog did not open");
    await c.tap("Mishmish", inside);
    await c.tap(c.t("service_checkup"), inside);
    const turns = [await move(c, DIALOG, "dialog-2", go, c.t("booking_step_time"))];
    await c.tap(day, inside);
    c.need("dialog-hours", await c.waitText(c.t("select_time")) && await c.waitFor("!![...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim().startsWith('" + TIME + "'))"), "no hour grid: " + (await c.text()).slice(-200));
    await c.tap(TIME, inside);
    turns.push(await move(c, DIALOG, "dialog-3", go, c.t("booking_step_review")));
    turns.push(await move(c, DIALOG, "dialog-back-2", before, c.t("booking_step_time")));
    turns.push(await move(c, DIALOG, "dialog-back-1", before, c.t("booking_step_pet")));
    c.check("dialog-was-scrolled", turns.some((r) => r.from > 0), "no step was left below its top: " + turns.map((r) => r.from).join(", "));

    await c.applyMutation();
    await c.tap(go, inside);
    await c.waitText(c.t("select_time"));
    await c.tap(go, inside);
    await c.tap(c.t("confirm_booking"), inside);
    const closed = await c.waitFor("!document.querySelector('[role=dialog]')", 8000);
    const sent = (await c.calls("/rest/v1/rpc/book_appointment", "POST")).length;
    c.check("books-at-the-end", closed && sent === 1, "dialog closed " + closed + ", bookings sent " + sent);
  },
};
