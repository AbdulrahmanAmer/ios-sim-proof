import { CLINIC, SECOND_CLINIC, callerClinic, fail, isAdminOf, isStaffOf, needOwnClinic, ok, refuse } from './lib.mjs';
import { signup } from './signup.mjs';
import { branches } from './branches.mjs';
import { staff } from './staff.mjs';
import { appointments } from './appointments.mjs';
import { pets as petAnswers } from './pets.mjs';
import { settings } from './settings.mjs';
import { PICTURE_BUCKET, pictures } from './pictures.mjs';
import { clinicState } from './state.mjs';
import { install } from './server.mjs';

const original = (await import(new URL('../../../preview/seeds/clinic.mjs?original', import.meta.url).href)).default;
export { CLINIC, SECOND_CLINIC };
const patient = original.tables._pets[0];
export const IDS = { pet: patient.id, appointment: original.tables._appts[0].id, member: 'u2' };
const ORIGINAL_USER = original.user.id;

const myClinics = (ctx) => ctx.t._members.filter((m) => m.user_id === ctx.me.userId && m.status === 'active');
const branchRows = (ctx) => myClinics(ctx).map((m) => ({ organization_id: ctx.t._orgs[0].id, clinic_id: m.clinic_id, clinic_name: ctx.t.clinics.find((c) => c.id === m.clinic_id)?.name, effective_role: m.role, role: m.role, active_staff: ctx.t._members.filter((o) => o.clinic_id === m.clinic_id && o.status === 'active').length, appointments_today: ctx.t._appts.filter((a) => a.inferred_clinic_id === m.clinic_id).length }));
const myBranch = (ctx, clinicId) => needOwnClinic(ctx, clinicId, "refused");

const session = {
  aleef_get_clinic_organization_overview: (_args, ctx) => {
    if (!ctx.me.organization) return null;
    const rows = branchRows(ctx);
    return { organization_id: ctx.t._orgs[0].id, selected_clinic_id: ctx.me.clinicId, active_staff: rows.reduce((sum, row) => sum + row.active_staff, 0), appointments_today: rows.reduce((sum, row) => sum + row.appointments_today, 0), branches: rows };
  },
  aleef_list_clinic_session_branches: (_args, ctx) => ({ branches: branchRows(ctx), selected_clinic_id: ctx.me.clinicId }),
  aleef_select_clinic_session_branch: ({ p_clinic_id }, ctx) => {
    ctx.t._selected[ctx.me.userId] = myBranch(ctx, p_clinic_id);
    return p_clinic_id;
  },
  aleef_clinic_branch_appointments: ({ p_clinic_id, p_operation }, ctx) => {
    myBranch(ctx, p_clinic_id);
    const list = { schedule: ctx.t._appts, requests: ctx.t._requests }[p_operation];
    return list ? ok(list.filter((row) => (row.clinic_id ?? row.inferred_clinic_id) === p_clinic_id)) : { success: true };
  },
  aleef_clinic_branch_patient_directory: ({ p_clinic_id }, ctx) => {
    myBranch(ctx, p_clinic_id);
    return { clinic_id: p_clinic_id, patients: petAnswers.get_clinic_pets({ p_clinic_id }, ctx).data.map(({ id, name, species, breed, checked_out, archived_at }) => ({ id, name, species, breed, checked_out, archived_at })) };
  },
  aleef_clinic_branch_services: ({ p_clinic_id, p_services }, ctx) => {
    myBranch(ctx, p_clinic_id);
    const clinic = ctx.t.clinics.find((c) => c.id === p_clinic_id);
    if (p_services) {
      if (!isAdminOf(ctx, p_clinic_id)) refuse(42501, "refused");
      clinic.services = p_services;
    }
    return { clinic_id: p_clinic_id, services: clinic.services, can_edit: isAdminOf(ctx, p_clinic_id) };
  },
};

const written = { ...signup, ...branches, ...staff, ...appointments, ...petAnswers, ...pictures, ...settings, ...session };

const same = {
  aleef_prelaunch_status: () => ({ required: false, allowed: true, active: true, settings: { mode: 'live' } }),
  check_idempotency: () => null,
  get_pet_visit_history: () => [{ id: 'vh1', visit_number: 1, appointment_date: new Date(Date.now() - 432000000).toISOString().slice(0, 10), appointment_time: '11:00:00', service_type: 'Checkup', status: 'completed', appointment_notes: null, is_follow_up: false, booked_at: new Date(Date.now() - 604800000).toISOString(), diagnosis: 'Healthy (dummy)', treatment: null, medical_notes: null, record_type: 'checkup' }],
};

const profile = (_args, tables, user) => {
  const mine = user.id === ORIGINAL_USER ? original.rpc.get_my_profile() : { id: user.id, email: user.email, full_name: user.user_metadata?.full_name ?? null, first_name: null, last_name: null, avatar_url: null, role: null, clinic_id: null, phone: null, job_title: null, preferences: {}, membership_status: null, clinic_name: null };
  return { ...mine, language: tables.profiles.find((row) => row.id === user.id)?.language ?? 'en' };
};

const profileOf = ({ t, user, persona }) => {
  const base = (persona?.rpc?.get_my_profile ?? profile)({}, t, user);
  if (t._removed[user.id]) return { ...base, clinic_id: null, clinic_name: null, role: null, membership_status: null };
  if (t._people[user.id]) return { ...base, ...t._people[user.id] };
  const rows = t._members.filter((m) => m.user_id === user.id && m.status === 'active');
  const selected = t._selected[user.id];
  const member = rows.find((m) => m.clinic_id === selected) ?? rows.find((m) => m.clinic_id === base.clinic_id) ?? rows[0];
  if (!member || (base.membership_status && base.membership_status !== 'active')) return base;
  return { ...base, clinic_id: member.clinic_id, clinic_name: t.clinics.find((c) => c.id === member.clinic_id)?.name ?? null, role: member.role, membership_status: 'active', ...(selected ? { choose_clinic_branch: false } : {}) };
};

const answered = { ...original.rpc, ...same, get_my_profile: profile };

export const SERVER_FUNCTIONS = `
accept_clinic_invite add_pet_medical_record aleef_activate_clinic_branch aleef_assign_clinic_staff_username aleef_change_managed_staff
aleef_clear_clinic_profile_logo aleef_clinic_signed_packet aleef_commercial_branding aleef_commercial_onboarding_context
aleef_configure_clinic_branch_draft aleef_enroll_signed_clinic_branch_addendum aleef_get_clinic_agreement_draft
aleef_get_clinic_agreement_signing_draft aleef_get_clinic_branch_activation aleef_get_clinic_export_manifest
aleef_get_clinic_patient_export_manifest aleef_get_commercial_onboarding_completion aleef_invite_clinic_branch_manager
aleef_invite_managed_clinic_staff aleef_open_clinic_signing_link aleef_paper_owner_registration aleef_prepare_clinic_branch_profile
aleef_read_clinic_proposal_invitation aleef_read_reviewed_medical_pdf aleef_register_medical_attachment aleef_request_clinic_discount
aleef_request_commercial_agreement_correction aleef_retry_commercial_staff_invite aleef_save_clinic_agreement_draft
aleef_save_clinic_branch_addendum_draft aleef_submit_clinic_commercial_proposal aleef_submit_commercial_onboarding
aleef_submit_commercial_recipient_question aleef_submit_paper_owner_registration aleef_submit_signed_clinic_registration
aleef_withdraw_clinic_discount archive_clinic_appointment archive_clinic_pet bulk_archive_clinic_appointments bulk_archive_clinic_pets
bulk_delete_clinic_appointments bulk_remove_pets_from_clinic_history bulk_unarchive_clinic_appointments bulk_unarchive_clinic_pets
clear_clinic_activity clinic_propose_reschedule complete_visit create_clinic_appointment delete_clinic_appointment delete_push_token
invite_clinic_staff log_clinic_activity lookup_pet_by_id lookup_pet_by_qr_token mark_request_viewed nudge_followup_owner
rebook_follow_up record_clinic_visit_weight remove_clinic_member remove_pet_from_clinic_history resolve_unattended_appointment
respond_to_appointment_request respond_to_counter_proposal revoke_clinic_invite start_clinic_visit unarchive_clinic_appointment
unarchive_clinic_pet update_clinic_appointment update_clinic_logo update_clinic_pet update_clinic_profile update_member_role
update_pet_owner_contact upsert_push_token verify_my_current_password
aleef_submit_clinic_proposal_branches aleef_clinic_commercial_question_history get_clinic_pet_vaccinations
aleef_active_clinic_staged_branding aleef_can_write_visit_medical aleef_get_clinic_branch_setup aleef_get_clinic_discount_management
aleef_list_clinic_contracts aleef_list_clinic_export_patients aleef_list_managed_clinic_staff aleef_list_managed_staff_branches
aleef_list_medical_attachments aleef_my_clinic_export_access get_my_pending_invites get_pet_medical_records
correct_clinic_vaccination_date get_clinic_pet_pictures
`.trim().split(/\s+/);
const unbacked = SERVER_FUNCTIONS.filter((name) => !Object.hasOwn(written, name));
if (unbacked.length) throw new Error('clinic fake: listed without an answer: ' + unbacked.join(', '));

export const BUCKETS = ['clinic-contracts', 'clinic-logos', 'pet-medical-documents', 'clinic-onboarding-branding', 'support-attachments', PICTURE_BUCKET];
export const EDGE_FUNCTIONS = ['clinic-agreement-review', 'clinic-launch-interest', 'clinic-username-signin', 'managed-staff-recovery', 'send-push-notification'];
export const CHANNELS = [(cId) => `appointments:clinic_${cId}`, (pId) => `notifications:user_${pId}`];
const notifications = [{ id: 'cn1', profile_id: ORIGINAL_USER, type: 'appointment_requested', title: 'New appointment request', message: "refused", read: false, action_url: '/app/appointments', data: {}, created_at: new Date(Date.now() - 86400000).toISOString() }];

export const ANSWERED = Object.keys({ ...written, ...answered });

const faked = !globalThis.clinicFake ? { probe: '__clinic_context', capture: () => {} } : install({
  buckets: BUCKETS,
  edgeFunctions: EDGE_FUNCTIONS,
  channels: CHANNELS,
  personas: (await import('./personas.mjs')).live,
  rpc: { written: { ...written }, original: answered },
  personaRpc: (persona, name) => persona?.rpc?.[name],
  profileOf,
});

export default {
  ...original,
  tables: { ...clinicState(original, ORIGINAL_USER), clinic_notifications: notifications },
  rpc: { get_my_profile: profile, [faked.probe]: (_args, tables, user) => faked.capture(tables, user) },
};
