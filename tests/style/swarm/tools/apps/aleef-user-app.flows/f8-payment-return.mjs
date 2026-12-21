const REF = "membership_solo_1797813170690_b1gboo";
const link = (id) => "(() => { const a = document.querySelector('#" + id + "'); if (a) a.click(); return !!a; })()";

export default {
  id: "F8", title: "payment return", persona: "omar", lane: "w7",
  mutations: { "failed-reads-paid": { answers: [{ match: "get-paymob-payment-status?orderRef=FAIL-", status: 200, body: { status: "paid", orderRef: "FAIL-" + REF, amount: 108000, currency: "EGP", planId: "solo", petIds: [] } }] } },
  async run(c) {
    const provider = c.proxy + "/__paymob/checkout?orderRef=" + REF + "&amount=108000";
    const back = async (id) => { await c.page.goto(provider); await c.settle(8000); c.need("provider-page-" + id, await c.page.eval(link(id)), "the provider page has no #" + id); await c.waitPath("/payments/paymob/return"); };

    await c.open("/owner");
    c.need("not-a-member-before", (await c.waitText("Biscuit")) && (await c.hasText(c.t("no_active_membership"))), "Omar's Home before paying: " + (await c.text()).slice(0, 160));

    await c.navigate("/owner/network");
    c.need("no-cover-before", (await c.waitText("Nile Paws Clinic")) && !(await c.hasText(c.t("directions_button"))), "the partner list before paying: " + (await c.text()).slice(0, 200));

    await c.navigate("/payments/paymob/return?orderRef=PAID-" + REF);
    c.need("paid-success", await c.waitText(c.t("payment_celebration_subtitle"), 20000), "no success screen for a paid order: " + (await c.text()).slice(0, 160));
    const fin = await c.calls("/functions/v1/finalize-membership-payment", "POST");
    c.check("paid-finalized-once", fin.length === 1 && fin[0].json?.orderRef === "PAID-" + REF, "finalize calls: " + JSON.stringify(fin.map((x) => x.json)));
    await c.navigate("/owner/network");
    const covered = (await c.waitText("Nile Paws Clinic")) && (await c.waitText(c.t("directions_button"), 8000));
    c.check("paid-cover-in-session", covered, "after a paid return, no reload, the partner list still treats him as a non-member (no '" + c.t("directions_button") + "'): " + (await c.text()).slice(0, 200));

    await c.clearCalls();
    await back("pay-paid");
    const again = await c.waitText(c.t("payment_celebration_subtitle"), 20000);
    const fin2 = await c.calls("/functions/v1/finalize-membership-payment", "POST");
    c.check("paid-return-from-provider", again && fin2.length === 1 && fin2[0].json?.orderRef === "PAID-" + REF, "success shown=" + again + ", finalize calls: " + JSON.stringify(fin2.map((x) => x.json)));
    await c.tap(c.t("payment_go_home"));
    c.check("paid-go-home", await c.waitPath("/owner"), "after the success screen he is at " + await c.path());
    await c.settle(8000);
    const homeNow = (await c.waitText("Biscuit", 10000)) ? await c.text() : "";
    c.check("paid-plan-on-home", homeNow.includes("Solo") && !homeNow.includes(c.t("no_active_membership")), "Home after a paid return, no reload: plan shown=" + homeNow.includes("Solo") + ", still says '" + c.t("no_active_membership") + "'=" + homeNow.includes(c.t("no_active_membership")) + ": " + homeNow.slice(0, 160));

    await c.clearCalls();
    await back("pay-pending");
    c.check("pending-verifying", await c.waitText(c.t("payment_pending_verification"), 30000), "no pending screen: " + (await c.text()).slice(0, 160));
    c.check("pending-not-finalized", (await c.calls("/functions/v1/finalize-membership-payment", "POST")).length === 0, "a pending payment was finalized");

    await c.clearCalls();
    await c.page.goto(c.site + "/payments/paymob/return?orderRef=VOID-" + REF); await c.settle(8000);
    const voided = await c.waitText(c.t("payment_cancelled"), 20000);
    c.check("voided-cancelled", voided && (await c.calls("/functions/v1/finalize-membership-payment", "POST")).length === 0, "cancelled screen shown=" + voided + ", finalize calls " + (await c.calls("/functions/v1/finalize-membership-payment", "POST")).length + ": " + (await c.text()).slice(0, 120));

    await c.clearCalls();
    await back("pay-failed");
    const failed = await c.waitText(c.t("payment_failed"), 20000);
    c.check("failed-not-finalized", failed && (await c.calls("/functions/v1/finalize-membership-payment", "POST")).length === 0, "failed screen shown=" + failed + ", finalize calls " + (await c.calls("/functions/v1/finalize-membership-payment", "POST")).length);
  },
};
