export const C1 = "c1111111-1111-4111-8111-111111111111";
const P1 = "a1111111-1111-4111-8111-111111111111", P2 = "a2222222-2222-4222-8222-222222222222";
export const HOURS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, hours: day === "Friday" ? "Closed" : "10:00 AM - 8:00 PM" }));
const TIME = "14:00";
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export function bookingDay() { const d = new Date(); for (let i = 2; i < 9; i++) { const c = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i); if (c.getDay() !== 5 && c.getMonth() === d.getMonth()) return c; } return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2); }

export default {
  id: "F6", title: "booking to confirmation", persona: "dina", lane: "w6",
  allowConsole: ["Supabase bookAppointment error", "Mutation error: Error: APPT_CONFLICT", "idx_unique_active_appointment_slot"],
  allowFailed: ["/rest/v1/rpc/book_appointment"],
  mutations: { "server-takes-taken-slot": { late: true, answers: [{ match: "/rest/v1/rpc/book_appointment", method: "POST", status: 200, body: [{ id: "x1", status: "pending" }] }] } },
  async run(c) {
    await c.patch("clinics?id=eq." + C1, { working_hours: JSON.stringify(HOURS) });
    const day = bookingDay();
    const book = async (pet, tag) => {
      await c.tap(c.t("book_appointment"));
      c.need("dialog-opens-" + tag, await c.waitText(c.t("select_service")), "the booking dialog did not open");
      await c.tap(pet, { within: "[role=dialog]" });
      await c.tap(c.t("service_checkup"), { within: "[role=dialog]" });
      await c.tap(c.t("continue_button"), { within: "[role=dialog]" });
      c.need("calendar-" + tag, await c.waitFor("!![...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === '" + day.getDate() + "' && !b.disabled)"), "no bookable day " + day.getDate());
      await c.tap(String(day.getDate()), { within: "[role=dialog]" });
      c.need("slots-" + tag, await c.waitText(c.t("select_time")) && await c.waitFor("!![...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim().startsWith('" + TIME + "'))"), "no hour grid for " + ymd(day) + ": " + (await c.text()).slice(-200));
    };

    await c.open("/owner/network");
    await c.tap("Nile Paws Clinic");
    c.need("clinic-opens", await c.waitPath("/owner/network/" + C1) && await c.waitText(c.t("book_appointment")), "the clinic page did not open at " + await c.path());
    await book("Mishmish", "first");
    await c.tap(TIME, { within: "[role=dialog]" });
    await c.tap(c.t("continue_button"), { within: "[role=dialog]" });
    await c.tap(c.t("confirm_booking"), { within: "[role=dialog]" });
    c.need("dialog-closes", await c.waitFor("!document.querySelector('[role=dialog]')", 15000), "the dialog stayed open after a confirmed booking");
    const booked = await c.calls("/rest/v1/rpc/book_appointment", "POST");
    const b = booked[0]?.json;
    const wrong = Object.entries({ p_pet_id: P1, p_clinic_id: C1, p_appointment_date: ymd(day), p_service_type: "Checkup" }).filter(([k, v]) => b?.[k] !== v).map(([k]) => k + "=" + JSON.stringify(b?.[k]));
    c.check("booking-sent", booked.length === 1 && wrong.length === 0 && String(b?.p_appointment_time).startsWith(TIME), "book_appointment calls " + booked.length + ", wrong: " + wrong.join("; ") + ", time " + b?.p_appointment_time);
    const avail = (await c.calls("/rest/v1/rpc/get_clinic_availability", "POST")).filter((x) => x.json?.p_date === ymd(day));
    c.check("availability-read", avail.length >= 1, "get_clinic_availability for " + ymd(day) + ": " + avail.length + " call(s)");

    await c.navigate("/owner/appointments");
    c.check("pending-in-list", await c.waitText("Mishmish", 10000) && await c.hasText(c.t("appointment_status_pending")), "Mishmish's pending appointment is not on the list: " + (await c.text()).slice(0, 200));

    await c.navigate("/owner/network/" + C1);
    await c.waitText(c.t("book_appointment"));
    await book("Rex", "held");
    const held = await c.page.eval("(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim().startsWith('" + TIME + "')); return b ? b.disabled || b.getAttribute('aria-disabled') === 'true' : null; })()");
    c.check("slot-held", held === true, "the " + TIME + " slot is " + (held === null ? "missing" : "offered") + " although Mishmish holds it");


    await c.applyMutation();
    await c.answer("/rest/v1/rpc/get_clinic_availability", { method: "POST", status: 200, body: [] });
    await c.open("/owner/network/" + C1);
    await c.waitText(c.t("book_appointment"));
    await book("Rex", "stale");
    await c.tap(TIME, { within: "[role=dialog]" });
    await c.tap(c.t("continue_button"), { within: "[role=dialog]" });
    await c.tap(c.t("confirm_booking"), { within: "[role=dialog]" });
    const said = await c.waitText(c.t("slot_taken_error"), 8000);
    const stays = await c.page.eval("!!document.querySelector('[role=dialog]')");
    c.check("taken-refused", said && stays, "taken text shown=" + said + ", dialog still open=" + stays);
  },
};
