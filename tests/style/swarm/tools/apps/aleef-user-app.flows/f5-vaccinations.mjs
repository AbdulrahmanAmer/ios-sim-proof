const P1 = "a1111111-1111-4111-8111-111111111111", P2 = "a2222222-2222-4222-8222-222222222222";
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const HOME_VACCINE = { id: "v9", slug: "deworm", name_en: "Deworming", name_ar: "مضاد الديدان", description_en: "Home dose", description_ar: "جرعة منزلية", default_interval_months: 3, default_post_series_interval_months: 3, dose_2_offset_days: null, requires_clinic: false, schedule_type: "single_recurring", species: ["cat", "dog"], is_active: true, sort_order: 9 };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const REMINDERS = [
  { id: "rs1", pet_id: P1, vaccine_key: "fvrcp", vaccine_id: "v2", custom_name: null, next_due_at: day(12), last_vaccination_id: "pv1", snoozed_until: null, snooze_count: 0, last_notified_at: null, last_notified_window: null, disabled_at: null, disabled_reason: null, reenable_check_due_at: null },
  { id: "rs2", pet_id: P2, vaccine_key: "rabies", vaccine_id: "v1", custom_name: null, next_due_at: day(-3), last_vaccination_id: "pv2", snoozed_until: null, snooze_count: 0, last_notified_at: null, last_notified_window: null, disabled_at: null, disabled_reason: null, reenable_check_due_at: null },
];

export default {
  id: "F5", title: "vaccinations add and skip", persona: "dina", lane: "w5",
  mutations: { "home-reads-stale": { answers: [{ match: "/rest/v1/pet_vaccination_reminder_state?select=*&pet_id=in", method: "GET", status: 200, body: REMINDERS }] } },
  async run(c) {
    await c.seed("vaccine_catalog", [HOME_VACCINE]);
    await c.open("/owner/pets/" + P1 + "/vaccinations/add");
    c.need("add-opens", await c.waitText(c.t("save_vaccination")), "the add screen did not open");
    await c.tap(c.t("vaccines_pick_button"));
    c.need("picker-opens", await c.waitText(c.t("vaccines_picker_title")), "the vaccine picker did not open");
    const done = c.t("vaccines_picker_done", { count: 1 });
    for (let i = 0; i < 4 && !(await c.hasText(done)); i++) { await c.tap(c.lang === "ar" ? HOME_VACCINE.name_ar : HOME_VACCINE.name_en, { within: "[role=dialog]", wait: 500 }); await c.sleep(300); }
    await c.tap(done);
    await c.waitGone(c.t("vaccines_picker_title"));
    await c.tap(c.t("save_vaccination"), { wait: 600 });
    c.need("add-lands-list", await c.waitPath("/owner/pets/" + P1 + "/vaccinations"), "after Save she is at " + await c.path());
    const posts = await c.calls("/rest/v1/pet_vaccinations", "POST");
    const row = posts[0]?.json?.[0] ?? posts[0]?.json;
    const wrong = Object.entries({ pet_id: P1, vaccine_id: "v9", administered_by_type: "owner", administered_at: today(), status: "active", dose_number: 1 }).filter(([k, v]) => row?.[k] !== v).map(([k, v]) => k + "=" + JSON.stringify(row?.[k]));
    c.check("dose-saved", posts.length === 1 && wrong.length === 0, "pet_vaccinations POSTs " + posts.length + ", wrong: " + wrong.join("; "));
    await c.settle(6000);
    const historyTab = c.t("vaccination_history_tab");
    const historyOpen = () => c.page.eval("[...document.querySelectorAll('[role=tab]')].some((e) => e.getAttribute('aria-selected') === 'true' && e.innerText.trim() === " + JSON.stringify(historyTab) + ")");
    for (let attempt = 0; attempt < 4 && !(await historyOpen()); attempt++) { await c.tap(historyTab); await c.sleep(500); }
    c.need("history-tab-open", await historyOpen(), "the history tab is not the selected one after 4 taps: " + (await c.text()).slice(0, 160));
    c.check("dose-in-history", await c.waitText(c.lang === "ar" ? HOME_VACCINE.name_ar : HOME_VACCINE.name_en, 10000), "the new dose is not on the list: " + (await c.text()).slice(0, 200));

    await c.open("/owner");
    c.need("home-alert", await c.waitText(c.t("vaccinations_alert_title")), "Home shows no vaccination alert for Rex's overdue rabies: " + (await c.text()).slice(0, 160));
    await c.open("/owner/pets/" + P2 + "/vaccinations");
    c.need("reminder-shown", await c.waitText(c.t("skip_this_time")), "no 'Skip this time' on Rex's reminder");
    await c.tap(c.t("skip_this_time"), { nth: 0 });
    c.need("skip-asks", await c.waitText(c.t("skip_this_time_confirm_title")), "no confirmation before skipping");
    await c.tap(c.t("skip_this_time"), { within: "[role=alertdialog], [role=dialog]" });
    const skipped = await c.waitFor("true", 1);
    const skipCalls = async () => (await c.calls("/rest/v1/rpc/skip_vaccination_reminder", "POST")).length;
    for (let i = 0; i < 40 && (await skipCalls()) === 0; i++) await c.sleep(250);
    const sent = await c.calls("/rest/v1/rpc/skip_vaccination_reminder", "POST");
    c.check("skip-sent", skipped && sent.length === 1 && sent[0].json?.p_reminder_id === "rs2", "skip calls: " + JSON.stringify(sent.map((s) => s.json)));
    c.check("skip-no-longer-due", await c.waitGone(c.t("skip_this_time"), 8000), "the reminder still offers 'Skip this time' after the skip");
    await c.navigate("/owner");
    await c.settle(6000);
    const home = (await c.waitText(c.t("meow_greeting_prefix"), 10000)) && (await c.waitText("Rex", 10000));
    c.check("home-alert-gone", home && !(await c.hasText(c.t("vaccinations_alert_title"))), home ? "Home still says '" + c.t("vaccinations_alert_title") + "'" : "Home did not render (no greeting, no Rex): " + (await c.text()).slice(0, 140));
  },
};
