// Dummy data for the LIVE user app (commit 75469cba). Reuses the owner seed, then adds what the live code reads on top.
// (structuredClone cannot copy the rpc functions, so tables and rpc are copied apart.)
import owner from './owner.mjs';
const live = { ...owner, tables: structuredClone(owner.tables), rpc: { ...owner.rpc } };
// MaintenanceGate (src/components/MaintenanceGate.tsx) asks aleef_prelaunch_status before it renders anything.
// Shape it checks: required/allowed/active booleans + settings object. Default: open to everyone, mode live
// (NOT the real prelaunch state, which is unknown). The dev toolbar actions in devbar/actions.mjs flip tables.__gate.
const GATES = {
  live: { required: false, allowed: true, active: true, settings: { mode: 'live' } },
  private: { required: true, allowed: false, active: true, settings: { mode: 'live' } },
  coming_soon: { required: false, allowed: true, active: true, settings: { mode: 'coming_soon', coming_soon_title: 'Coming soon (dummy)', coming_soon_subtitle: 'Dummy subtitle', show_early_bird_form: true } },
  maintenance: { required: false, allowed: true, active: true, settings: { mode: 'maintenance', maintenance_message: 'Dummy maintenance message.' } },
};
live.tables.__gate = 'live';
live.rpc.aleef_prelaunch_status = (_a, t) => GATES[t.__gate] || GATES.live;
// fallback path of the gate (older deployments)
live.tables.maintenance_settings = [{ id: 'ms1', key: 'app_status', active: true, description: 'dummy', value: { mode: 'live' } }];
// Tables / RPCs the live code reads that the old owner seed lacks (found by looking at the first shots: empty notifications, medical history, vaccination reminders).
const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const P1 = 'a1111111-1111-4111-8111-111111111111', P2 = 'a2222222-2222-4222-8222-222222222222', U = '11111111-1111-4111-8111-111111111111';
live.tables.user_notifications = structuredClone(live.tables.notifications);
for (const v of live.tables.pet_vaccinations) Object.assign(v, { custom_name: null, custom_interval_months: null, administered_by_user_id: U, post_series_interval_months_override: null, qr_session_id: null });
live.tables.pet_vaccination_reminder_state = [
  { id: 'rs1', pet_id: P1, vaccine_key: 'fvrcp', vaccine_id: 'v2', custom_name: null, next_due_at: day(12), last_vaccination_id: 'pv1', snoozed_until: null, snooze_count: 0, last_notified_at: null, last_notified_window: null, disabled_at: null, disabled_reason: null, reenable_check_due_at: null },
  { id: 'rs2', pet_id: P2, vaccine_key: 'rabies', vaccine_id: 'v1', custom_name: null, next_due_at: day(-3), last_vaccination_id: 'pv2', snoozed_until: null, snooze_count: 0, last_notified_at: null, last_notified_window: null, disabled_at: null, disabled_reason: null, reenable_check_due_at: null },
];
const records = [
  { id: 'mr1', pet_id: P1, diagnosis: 'Mild ear irritation', treatment: 'Ear drops for 5 days', notes: 'Dummy record.', record_date: day(-40), created_at: ts(-40), source_clinic_name: 'Nile Paws Clinic', visit_session_id: null },
  { id: 'mr2', pet_id: P2, diagnosis: 'Healthy, annual checkup', treatment: 'None', notes: 'Dummy record.', record_date: day(-12), created_at: ts(-12), source_clinic_name: 'Giza Vet Care', visit_session_id: null },
];
live.rpc.aleef_list_owner_medical_records = (a) => records.filter((r) => r.pet_id === a.p_pet_id);
live.rpc.aleef_list_medical_attachments = () => [];
live.rpc.aleef_get_public_clinic_discounts = () => [];
live.rpc.aleef_get_my_appointment_discount_quotes = () => [];
// Seed gap fix (2026-12-19): the live My Pets page counts only status "pending" or "approved" (pages/owner/Pets.tsx),
// the old owner seed used "confirmed" for the upcoming checkup, so Pets said "No upcoming appointments" while Home listed one.
for (const a of live.tables.appointments) if (a.status === 'confirmed') a.status = 'approved';
// Edge functions the live code calls. The payment return page asks get-paymob-payment-status?orderRef=...:
// the order reference decides the answer, so a shot can pick the state (PAID-* paid, FAIL-* failed, VOID-* voided, else pending).
// A value that is a function gets (URLSearchParams, tables) from fake-supabase.mjs.
live.functions = {
  ...(owner.functions || {}),
  'get-paymob-payment-status': (q) => {
    const ref = q.get('orderRef') || '';
    const status = /^PAID/i.test(ref) ? 'paid' : /^FAIL/i.test(ref) ? 'failed' : /^VOID/i.test(ref) ? 'voided' : 'pending';
    return { status, orderRef: ref, amount: 24900, currency: 'EGP', paidAt: status === 'paid' ? new Date().toISOString() : null, planId: 'premium', petIds: [] };
  },
  'finalize-membership-payment': { success: true, orderRef: 'PAID-DEMO', alreadyProcessed: true },
};
export default live;
