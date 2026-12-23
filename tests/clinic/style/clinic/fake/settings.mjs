import { CLINIC, PASSWORD, callerClinic, clinicOf, dayFromNow, fail, inDays, isAdminOf, logActivity, lower, memberOf, needAdmin, needOwner, now, ok, refuse, uuid } from './lib.mjs';
import { uniquePhone } from './signup.mjs';
import { clinicPets } from './pets.mjs';
import { clinicOfRow } from './appointments.mjs';

const PROFILE_FIELDS = ['name', 'type', 'address', 'phone', 'email', 'description', 'location_url', 'services', 'working_hours', 'working_days', 'governorate'];

const updateProfile = (args, ctx) => {
  const clinicId = ctx.me.clinicId;
  if (!clinicId) return fail("refused");
  if (memberOf(ctx.t, ctx.me.userId, clinicId)?.role !== 'owner') return fail("refused");
  if (args.p_phone && ctx.t.clinics.some((c) => c.id !== clinicId && c.phone === args.p_phone)) uniquePhone();
  const clinic = clinicOf(ctx.t, clinicId);
  for (const key of PROFILE_FIELDS) if (args['p_' + key] != null) clinic[key] = args['p_' + key];
  logActivity(ctx, clinicId, 'profile_update', 'Clinic Profile Updated', 'Clinic profile information was updated');
  return { success: true };
};

const grantedClinic = (ctx, clinicId) => Boolean(ctx.me.exportGrant) && clinicId === CLINIC;
const mayExport = (ctx, clinicId) => Boolean(ctx.me.userId) && (isAdminOf(ctx, clinicId) || grantedClinic(ctx, clinicId));
const exportClinic = (ctx, clinicId) => {
  if (!mayExport(ctx, clinicId)) refuse(42501, "refused");
  return clinicOf(ctx.t, clinicId) ?? refuse('P0001', "not_found");
};
const scannedRows = (ctx, clinicId) => clinicPets(ctx, clinicId, true);
const manifest = (ctx, clinic, petIds, action, title, description) => {
  const chosen = (petId) => petIds.includes(petId);
  const documents = ctx.t._attachments.filter((d) => d.clinic_id === clinic.id && chosen(d.pet_id));
  logActivity(ctx, clinic.id, action, title, description);
  return {
    version: '1.0', exported_at: now(), clinic_id: clinic.id, clinic_name: clinic.name,
    patients: scannedRows(ctx, clinic.id).filter((p) => chosen(p.id)).map((p) => ({ clinic_patient_id: p.scanned_pet_id, pet_id: p.id, name: p.name, species: p.species, breed: p.breed, age: p.age, gender: p.gender, weight: p.weight, color: p.color, owner_name: p.owner_name, owner_email: p.owner_email, owner_phone: p.owner_phone, notes: p.notes, first_scan_at: p.first_scan_at, last_visit: p.last_scan_at, total_visits: p.total_visits, status: p.status })),
    appointments: ctx.t._appts.filter((a) => clinicOfRow(a) === clinic.id && chosen(a.pet_id ?? a.patient_id)).map((a) => ({ id: a.id, pet_id: a.pet_id ?? a.patient_id, date: a.appointment_date, time: a.appointment_time, service: a.service_type, status: a.status, notes: a.notes, created_at: a.created_at, clinic_response_note: a.clinic_response_note ?? null })),
    medical_records: ctx.t._records.filter((r) => r.clinic_id === clinic.id && chosen(r.pet_id)).map((r) => ({ id: r.id, pet_id: r.pet_id, type: r.record_type, diagnosis: r.diagnosis, treatment: r.treatment, notes: r.notes, record_date: r.record_date, created_at: r.created_at })),
    documents: documents.map(({ id, pet_id, medical_record_id, visit_session_id, category, original_filename, storage_path, mime_type, size_bytes, uploaded_at }) => ({ id, pet_id, medical_record_id, visit_session_id, category, original_filename, storage_path, mime_type, size_bytes, uploaded_at })),
  };
};

const requestDiscount = ({ p_service_key, p_offered_pct, p_starts_at, p_ends_at }, ctx) => {
  if (!ctx.me.userId) refuse(42501, "refused");
  const clinicId = callerClinic(ctx);
  if (!clinicId || !isAdminOf(ctx, clinicId)) refuse(42501, "refused");
  const offered = clinicOf(ctx.t, clinicId).services?.map(lower) ?? [];
  if (p_service_key !== 'all' && !offered.includes(lower(p_service_key)) && !ctx.t._commitments.some((c) => c.clinic_id === clinicId && c.service_key === p_service_key)) refuse('P0001', "refused");
  if (!p_starts_at || Date.parse(p_starts_at) < Date.now() - 300000 || (p_ends_at && Date.parse(p_ends_at) <= Date.parse(p_starts_at))) refuse('P0001', "refused");
  if (!(p_offered_pct > 0 && p_offered_pct <= 100) || Math.round(p_offered_pct * 100) / 100 !== p_offered_pct) refuse('23514', "refused");
  const offer = { id: uuid(), clinic_id: clinicId, service_key: p_service_key, offered_pct: p_offered_pct, starts_at: p_starts_at, ends_at: p_ends_at ?? null, status: 'pending', review_note: null, created_at: now() };
  ctx.t._offers.unshift(offer);
  return { success: true, id: offer.id, status: 'pending' };
};
const withdrawDiscount = ({ p_offer_id }, ctx) => {
  if (!ctx.me.userId) refuse(42501, "refused");
  const clinicId = callerClinic(ctx);
  if (!clinicId || !isAdminOf(ctx, clinicId)) refuse(42501, "refused");
  const offer = ctx.t._offers.find((o) => o.id === p_offer_id && o.clinic_id === clinicId && ['pending', 'approved'].includes(o.status)) ?? refuse('P0001', "refused");
  let end = now();
  if (offer.status === 'pending' || offer.starts_at > now()) offer.status = 'withdrawn';
  else { end = [offer.ends_at, inDays(1)].filter(Boolean).sort()[0]; offer.ends_at = end; }
  return { success: true, effective_end: end };
};
const discounts = ({ p_clinic_id }, ctx) => {
  const clinicId = p_clinic_id ?? callerClinic(ctx);
  needAdmin(ctx, clinicId, "refused");
  return { clinic_id: clinicId, clinic_services: clinicOf(ctx.t, clinicId).services ?? [], commitments: ctx.t._commitments.filter((c) => c.clinic_id === clinicId), offers: ctx.t._offers.filter((o) => o.clinic_id === clinicId) };
};

const clearActivity = (_args, ctx) => {
  if (!ctx.me.userId) return fail("refused");
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  ctx.t._cleared[ctx.me.userId] = now();
  return { success: true };
};
const logEntry = ({ p_activity_type, p_title, p_description }, ctx) => {
  if (!ctx.me.userId) return fail("refused");
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  logActivity(ctx, clinicId, p_activity_type, p_title, p_description);
  return { success: true };
};
const activity = (_args, ctx) => ok(ctx.t._activity.filter((a) => a.clinic_id === callerClinic(ctx) && a.created_at > (ctx.t._cleared[ctx.me.userId] ?? '')));

const upsertToken = ({ p_token, p_platform = 'android' }, ctx) => {
  if (!ctx.me.userId) return fail("refused");
  ctx.t.push_tokens = ctx.t.push_tokens.filter((row) => row.token !== p_token && !(row.user_id === ctx.me.userId && row.platform === p_platform));
  ctx.t.push_tokens.push({ id: uuid(), user_id: ctx.me.userId, token: p_token, platform: p_platform, updated_at: now() });
  return { success: true };
};
const deleteToken = ({ p_token }, ctx) => {
  ctx.t.push_tokens = ctx.t.push_tokens.filter((row) => !(row.token === p_token && row.user_id === ctx.me.userId));
  return null;
};

const checkPassword = ({ p_password }, ctx) => Boolean(ctx.me.userId && p_password) && p_password === (ctx.t._passwords[ctx.me.userId] ?? PASSWORD);

const stats = (_args, ctx) => {
  const clinicId = callerClinic(ctx);
  const pets = clinicId ? clinicPets(ctx, clinicId, false) : [];
  const appts = ctx.t._appts.filter((a) => a.inferred_clinic_id === clinicId && !a.trashed_at);
  const follow = ctx.t._followUps.filter((f) => (f.clinic_id ?? f.inferred_clinic_id) === clinicId && !['cancelled', 'completed'].includes(f.status));
  return {
    success: true, total_pets: pets.length, appointments_today: appts.filter((a) => a.appointment_date === dayFromNow(0)).length,
    active_staff: ctx.t._members.filter((m) => m.clinic_id === clinicId && m.status === 'active').length, weekly_scans: pets.length,
    pending_requests: ctx.t._requests.filter((r) => r.clinic_id === clinicId && r.status === 'pending').length,
    checked_in_today: pets.filter((p) => !p.checked_out).length, checked_out_today: pets.filter((p) => p.checked_out).length,
    pending_follow_ups: follow.length, overdue_follow_ups: follow.filter((f) => f.appointment_date < dayFromNow(0)).length,
    appointments_this_week: appts.length, new_pets_this_week: 0, top_service: appts[0]?.service_type ?? null, unattended_count: 0,
  };
};

export const settings = {
  aleef_my_clinic_export_access: (_args, ctx) => {
    if (!ctx.me.userId) refuse(42501, "refused");
    return ctx.me.exportGrant ? [{ clinic_id: CLINIC, clinic_name: clinicOf(ctx.t, CLINIC).name, grant_id: 'gr1', expires_at: inDays(6), granted_at: inDays(-1) }] : [];
  },
  update_clinic_profile: updateProfile,
  get_clinic_profile: (_args, ctx) => (callerClinic(ctx) ? ok(clinicOf(ctx.t, ctx.me.clinicId)) : fail("refused")),
  get_clinic_dashboard_stats: stats,
  aleef_list_clinic_export_patients: ({ p_clinic_id }, ctx) => {
    if (!mayExport(ctx, p_clinic_id)) refuse(42501, "refused");
    return scannedRows(ctx, p_clinic_id).map(({ id, name, owner_name }) => ({ id, name, owner_name })).sort((a, b) => a.name.localeCompare(b.name));
  },
  aleef_get_clinic_export_manifest: ({ p_clinic_id }, ctx) => {
    const clinic = exportClinic(ctx, p_clinic_id);
    return manifest(ctx, clinic, scannedRows(ctx, clinic.id).map((p) => p.id), 'clinic_data_export_requested', 'Clinic data export requested', 'Clinic owner initiated a clinic-scoped data export');
  },
  aleef_get_clinic_patient_export_manifest: ({ p_clinic_id, p_pet_id }, ctx) => {
    const clinic = exportClinic(ctx, p_clinic_id);
    if (!scannedRows(ctx, clinic.id).some((p) => p.id === p_pet_id)) refuse(42501, "refused");
    return manifest(ctx, clinic, [p_pet_id], 'clinic_patient_export_requested', 'Patient data export requested', 'Clinic owner initiated a single-patient data export');
  },
  aleef_request_clinic_discount: requestDiscount,
  aleef_withdraw_clinic_discount: withdrawDiscount,
  aleef_get_clinic_discount_management: discounts,
  clear_clinic_activity: clearActivity,
  log_clinic_activity: logEntry,
  get_clinic_activity: activity,
  upsert_push_token: upsertToken,
  delete_push_token: deleteToken,
  verify_my_current_password: checkPassword,
};
