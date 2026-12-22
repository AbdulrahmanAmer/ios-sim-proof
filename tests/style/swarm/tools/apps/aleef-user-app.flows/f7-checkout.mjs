const P1 = "a1111111-1111-4111-8111-111111111111";
const CARD = 5481583;
const EXPECTED = (orderRef, platform) => ({
  orderRef, amountMinor: 120000, currency: "EGP",
  customer: { email: "dummy.owner@example.invalid", firstName: "Dina", lastName: "Sample", phone: "01000000000" },
  planId: "solo", petIds: [P1], platform, paymentMethodId: CARD, couponId: "coupon-10", couponCode: "SAVE10",
  couponAmountMinor: 12000, walletCreditUsedMinor: 0, originalAmountMinor: 150000, discountAmountMinor: 30000, finalAmountMinor: 108000,
});

export default {
  id: "F7", title: "checkout to the Paymob page", persona: "dina", lane: "w7",
  generic: "none",
  allowFailed: ["/functions/v1/validate-coupon"],
  answers: [
    { match: "/rest/v1/memberships", method: "GET", status: 200, body: [] },
    { match: "/rest/v1/membership_pets", method: "GET", status: 200, body: [] },
  ],
  mutations: { "intention-without-url": { answers: [{ match: "/functions/v1/create-paymob-intention", method: "POST", status: 200, body: { orderRef: "x", amount: 108000, currency: "EGP" } }] } },
  async run(c) {
    await c.open("/owner/membership");
    c.need("plans-open", await c.waitText(c.t("select_plan")), "the plans did not open: " + (await c.text()).slice(0, 120));
    await c.tap(c.t("select_plan"), { nth: 0 });
    await c.tap(c.t("subscribe_now_button"));
    c.need("pets-step", await c.waitText(c.t("select_pet_for_membership")), "the pet step did not open");
    await c.tap("Mishmish", { within: "[role=dialog]" });
    await c.tap(c.t("confirm_button"), { within: "[role=dialog]" });
    c.need("review-step", await c.waitText(c.t("coupon_code_label")), "the review step did not open");

    await c.fill(c.t("coupon_code_label"), "BOOM");
    await c.tap(c.t("apply_coupon"));
    const couldNot = await c.waitText(c.t("coupon_check_failed"), 8000);
    c.check("coupon-check-failed", couldNot && !(await c.hasText(c.t("coupon_invalid"))), "could-not-check shown=" + couldNot + ", said invalid=" + await c.hasText(c.t("coupon_invalid")));
    await c.fill(c.t("coupon_code_label"), "NOPE");
    await c.tap(c.t("apply_coupon"));
    c.check("coupon-invalid", await c.waitText(c.t("coupon_invalid"), 8000), "an invalid coupon is not called invalid: " + (await c.text()).slice(-200));
    await c.fill(c.t("coupon_code_label"), "SAVE10");
    await c.tap(c.t("apply_coupon"));
    c.need("coupon-applied", await c.waitText(new RegExp("(^|\\| )1080( " + c.t("egp_currency") + ")?( \\||$)")), "the final price is not 1080 after SAVE10: " + (await c.text()).slice(-200));
    await c.generic("review");
    const asked = (await c.calls("/functions/v1/validate-coupon", "POST")).map((x) => x.json);
    c.check("coupon-asked", JSON.stringify(asked) === JSON.stringify([{ code: "BOOM", planId: "solo", amountMinor: 120000 }, { code: "NOPE", planId: "solo", amountMinor: 120000 }, { code: "SAVE10", planId: "solo", amountMinor: 120000 }]), "validate-coupon bodies: " + JSON.stringify(asked));

    await c.tap(c.t("continue_to_payment"), { within: "[role=dialog]" });
    c.need("pay-step", await c.waitText(c.t("pay_with_card")), "the payment step did not open");
    await c.tap(c.t("pay_with_card"), { within: "[role=dialog]" });
    await c.tap(c.t("continue_to_payment"), { within: "[role=dialog]" });
    for (let i = 0; i < 40 && (await c.calls("/functions/v1/create-paymob-intention", "POST")).length === 0; i++) await c.sleep(250);
    const sent = await c.calls("/functions/v1/create-paymob-intention", "POST");
    const ref = sent[0]?.json?.orderRef ?? "";
    c.check("intention-body", sent.length === 1 && /^membership_solo_\d+_[a-z0-9]+$/.test(ref) && sent[0].body === JSON.stringify(EXPECTED(ref, c.page.native ? "ios" : "web")), "create-paymob-intention " + sent.length + "x; body " + sent[0]?.body);
    const there = await c.waitFor("location.pathname === '/__paymob/checkout'", 10000);
    const shown = there ? await c.page.eval("document.querySelector('#order')?.textContent") : null;
    await c.sleep(1200);
    const total = (await c.calls("/functions/v1/create-paymob-intention", "POST")).length;
    c.check("at-paymob", there && shown === ref && total === 1, "at " + (await c.page.eval("location.href")).slice(0, 100) + ", provider page shows order " + shown + ", sent " + ref + "; intentions sent in all: " + total);
  },
};
