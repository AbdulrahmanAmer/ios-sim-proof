const P1 = "a1111111-1111-4111-8111-111111111111", M1 = "e1111111-1111-4111-8111-111111111111", U = "11111111-1111-4111-8111-111111111111";
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const iso = (n) => new Date(Date.now() + n * 86400000).toISOString();

const memberRows = [
  { match: "/rest/v1/memberships", method: "GET", status: 200, body: [{ id: M1, user_id: U, plan_name: "Family", status: "active", price: 1200, start_date: day(-60), expiry_date: iso(305), auto_renew: true, created_at: iso(-60) }] },
  { match: "/rest/v1/membership_pets", method: "GET", status: 200, body: [{ membership_id: M1, pet_id: P1, created_at: iso(-60) }] },
];

export const QR_PROBE = "(() => { const cv = document.querySelector('canvas'); if (!cv || !cv.width) return 'no canvas'; let d; try { d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; } catch (e) { return 'not readable in this browser (' + (e && e.name) + ': ' + (e && e.message) + '), canvas ' + cv.width + ' x ' + cv.height; } const seen = new Set(); for (let i = 0; i < d.length && seen.size < 3; i += 4 * 97) seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return seen.size > 1 ? 'drawn' : 'blank'; })()";

export default {
  id: "F4", title: "ID card", persona: "dina", lane: "w4",
  mutations: { "cover-never-changes": { answers: memberRows } },
  async run(c) {
    await c.open("/owner/pets/" + P1 + "/card");
    c.need("card-opens", await c.waitText(c.t("digital_id_card_title")) && await c.hasText("Mishmish"), "the card did not open: " + (await c.text()).slice(0, 120));
    const valid = await c.hasText(c.t("valid_until")) && await c.hasText(c.t("active_status")) && !(await c.hasText(c.t("no_membership_status")));
    c.check("member-valid", valid, "member card: " + (await c.text()).slice(0, 300));

    await c.tap(c.t("id_flip_card"));
    const back = await c.waitText(c.t("id_back_side"));
    const qr = await c.page.eval(QR_PROBE);
    c.check("flip-qr", back && qr === "drawn", "back side shown=" + back + ", qr " + qr);

    await c.navigate("/owner/pets/" + P1);
    c.need("left-card", await c.waitText(c.t("medical_history_title")), "the pet page did not open");
    const coverReads = async () => (await c.calls("/rest/v1/membership", "GET")).length;
    const readsBefore = await coverReads();
    await c.answer("/rest/v1/memberships", { method: "GET", status: 200, body: [] });
    await c.answer("/rest/v1/membership_pets", { method: "GET", status: 200, body: [] });
    await c.navigate("/owner/pets/" + P1 + "/card");
    c.need("card-reopens", await c.waitText(c.t("digital_id_card_title")), "the card did not reopen");
    const noCover = await c.waitText(c.t("no_membership_status"), 6000);
    const readsAfter = await coverReads();
    c.check("not-valid-after", noCover && !(await c.hasText(c.t("valid_until"))) && readsAfter > readsBefore, "no-membership shown=" + noCover + ", cover reads " + readsBefore + " -> " + readsAfter + ", text " + (await c.text()).slice(0, 200));
  },
};
