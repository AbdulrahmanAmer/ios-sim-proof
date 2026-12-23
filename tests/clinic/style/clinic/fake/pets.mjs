import { callerClinic, clinicOf, dayFromNow, fail, isPast, isStaffOf, logActivity, now, ok, refuse, uuid } from './lib.mjs';
import { clinicOfRow, findAppointment } from './appointments.mjs';

const CHECK_IN_STATUSES = ['scheduled', 'approved', 'confirmed', 'pending', 'counter_proposed', 'in_progress'];
const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const CATEGORIES = ['prescription', 'xray', 'lab_result', 'medical_report', 'other'];
const MAX_ATTACHMENT_BYTES = 15728640;

export const scannedBy = (t, clinicId, petId) => t._scanned.find((row) => row.clinic_id === clinicId && row.pet_id === petId);
export const openVisit = (t, clinicId, petId) => t.pet_clinic_sessions.find((s) => s.clinic_id === clinicId && s.pet_id === petId && !s.ended_at);
const petOf = (t, id) => t._pets.find((p) => p.id === id);
const isFuture = (date, time) => !isPast(date, time ?? '00:00');
const activeClinic = (ctx) => {
  const clinicId = callerClinic(ctx);
  return clinicId && clinicOf(ctx.t, clinicId)?.status === 'active' ? clinicId : null;
};

export const clinicPets = (ctx, clinicId, includeArchived) => ctx.t._pets.flatMap((pet) => {
  const link = scannedBy(ctx.t, clinicId, pet.id);
  return link && (includeArchived || !link.archived_at) ? [{ pet_registered: true, registration_status: 'active', breed_type: null, ...pet, archived_at: link.archived_at, checked_out: !openVisit(ctx.t, clinicId, pet.id) && pet.checked_out }] : [];
});

const todayAppointment = (ctx, clinicId, petId) => {
  const row = ctx.t._appts.filter((a) => (a.pet_id ?? a.patient_id) === petId && clinicOfRow(a) === clinicId && a.appointment_date === dayFromNow(0) && CHECK_IN_STATUSES.includes(a.status) && !a.trashed_at && !a.archived_at)
    .sort((a, b) => a.appointment_time.localeCompare(b.appointment_time))[0];
  return row ? { id: row.id, status: row.status, appointment_date: row.appointment_date, appointment_time: row.appointment_time, service_type: row.service_type, notes: row.notes, staff_id: row.staff_id, is_follow_up: Boolean(row.is_follow_up) } : null;
};

const forbidden = (message) => ({ success: false, error: 'forbidden', message });
const clinicRefusal = (ctx, clinicId) => {
  if (!ctx.me.userId || !clinicId || !isStaffOf(ctx, clinicId)) return forbidden("refused");
  return clinicOf(ctx.t, clinicId)?.status === 'active' ? null : forbidden("refused");
};
const notFound = { success: false, error: 'pet_not_found', message: "not_found" };

const petCard = (ctx, clinicId, pet) => {
  const member = Boolean(pet.subscription_active);
  return {
    success: true, pet_registered: true, membership_status: member ? 'active' : 'inactive', subscription_active: member,
    pet: { id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, breed_type: pet.breed_type ?? 'unknown', age: pet.age, date_of_birth: pet.date_of_birth, weight: pet.weight, color: pet.color, picture_url: pet.image_url, status: pet.status, gender: pet.gender, owner_name: pet.owner_name ?? 'Unknown', medical_history: null, vaccination_records: null },
    owner: { id: pet.owner_id, full_name: pet.owner_name ?? 'Unknown', email: pet.contact_after_check_in ? null : pet.owner_email, phone: pet.contact_after_check_in ? null : pet.owner_phone, contact_after_check_in: Boolean(pet.contact_after_check_in) },
    membership: member ? { plan_name: 'Dummy plan', status: 'active', expiry_date: null, auto_renew: false } : null,
    today_appointment: todayAppointment(ctx, clinicId, pet.id),
    message: member ? 'Pet is registered with an active membership.' : 'Pet is registered. Membership is inactive; standard clinic pricing applies.',
  };
};

const lookupById = ({ p_pet_id, p_clinic_id }, ctx) => {
  const refused = clinicRefusal(ctx, p_clinic_id);
  if (refused) return refused;
  const code = String(p_pet_id ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(code)) return { success: false, error: 'invalid_input', message: "refused" };
  const found = ctx.t._pets.filter((p) => p.id.replace(/-/g, '').toUpperCase().startsWith(code));
  if (!found.length) return notFound;
  if (found.length > 1) return { success: false, error: 'ambiguous_pet_id', message: "refused" };
  return petCard(ctx, p_clinic_id, found[0]);
};

const lookupByQr = ({ p_token, p_clinic_id }, ctx) => {
  const clinicId = p_clinic_id ?? callerClinic(ctx);
  const refused = clinicRefusal(ctx, clinicId);
  if (refused) return refused;
  const token = String(p_token ?? '').trim();
  const invalidToken = (message) => ({ success: false, error: 'invalid_token', message });
  if (!token) return { success: false, error: 'invalid_input', message: "refused" };
  if (token.startsWith('PETID:') || /^[0-9A-Fa-f]{8}$/.test(token)) return lookupById({ p_pet_id: token.replace(/^PETID:/, ''), p_clinic_id: clinicId }, ctx);
  const coded = token.startsWith('PETQR:');
  const id = token.replace(/^(PETQR|ALEEF-PET):/, '');
  if (!coded && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return invalidToken("refused");
  const pet = petOf(ctx.t, id);
  if (coded && !pet) return invalidToken("refused");
  return pet ? petCard(ctx, clinicId, pet) : notFound;
};

const startVisit = (args, ctx) => {
  if (!ctx.me.userId) refuse('P0001', "refused");
  if (!isStaffOf(ctx, args.p_clinic_id)) refuse('P0001', "refused");
  if (clinicOf(ctx.t, args.p_clinic_id)?.status !== 'active') refuse(42501, "refused");
  const pet = petOf(ctx.t, args.p_pet_id);
  if (!pet || pet.owner_id !== args.p_owner_id) refuse('P0001', "refused");
  let appointment = null;
  if (args.p_appointment_id) {
    appointment = findAppointment(ctx.t, args.p_appointment_id);
    if (!appointment || (appointment.pet_id ?? appointment.patient_id) !== pet.id || clinicOfRow(appointment) !== args.p_clinic_id || appointment.trashed_at || appointment.archived_at) refuse('P0001', "refused");
    if (!CHECK_IN_STATUSES.includes(appointment.status)) refuse('P0001', "refused");
  }
  let session = openVisit(ctx.t, args.p_clinic_id, pet.id);
  const expected = args.p_metadata?.expected_session_id || null;
  if (args.p_metadata?.expected_session_checked && (session?.id ?? null) !== expected) refuse('55000', "refused");
  const resumed = Boolean(session);
  let scanEvent = null;
  if (resumed) {
    if (args.p_appointment_id && session.appointment_id && session.appointment_id !== args.p_appointment_id) refuse('55000', "refused");
    session.appointment_id ??= args.p_appointment_id ?? null;
  } else {
    scanEvent = uuid();
    session = { id: uuid(), pet_id: pet.id, clinic_id: args.p_clinic_id, appointment_id: args.p_appointment_id ?? null, started_at: now(), created_at: now(), ended_at: null, end_reason: null };
    ctx.t.pet_clinic_sessions.push(session);
    logActivity(ctx, args.p_clinic_id, 'scan', 'Pet scanned', pet.name + ' checked in');
  }
  if (appointment && ['scheduled', 'approved', 'confirmed'].includes(appointment.status)) Object.assign(appointment, { status: 'in_progress', checked_in_at: now() });
  const link = scannedBy(ctx.t, args.p_clinic_id, pet.id);
  if (link) link.archived_at = null;
  else ctx.t._scanned.push({ clinic_id: args.p_clinic_id, pet_id: pet.id, archived_at: null });
  pet.checked_out = false;
  return { success: true, scan_event_id: scanEvent, scanned_pet_id: pet.scanned_pet_id ?? pet.id, session_id: session.id, appointment_id: session.appointment_id, was_reactivated: false, was_resumed: resumed, subscription_active: Boolean(pet.subscription_active), visit_reason: args.p_visit_reason ?? appointment?.service_type ?? null };
};

const checkoutRefusal = (error) => ({ success: false, step: 'checkout', error });

const completeVisit = ({ p_pet_id, p_appointment_id }, ctx) => {
  if (!ctx.me.userId) return checkoutRefusal("refused");
  const clinicId = ctx.me.clinicId;
  if (!clinicId || !isStaffOf(ctx, clinicId)) return checkoutRefusal("refused");
  if (!scannedBy(ctx.t, clinicId, p_pet_id)) return checkoutRefusal("not_found");
  const session = ctx.t.pet_clinic_sessions.filter((s) => s.pet_id === p_pet_id && s.clinic_id === clinicId).at(-1);
  if (!session) return checkoutRefusal("refused");
  if (p_appointment_id && p_appointment_id !== session.appointment_id) refuse('P0001', "refused");
  if (session.ended_at) return { success: true, checkout: { success: true, already_checked_out: true, visit_session_id: session.id, linked_appointment_id: session.appointment_id, appointment_id: null }, appointment: null };
  Object.assign(session, { ended_at: now(), end_reason: 'checked_out' });
  const pet = petOf(ctx.t, p_pet_id);
  pet.checked_out = true;
  const row = session.appointment_id && findAppointment(ctx.t, session.appointment_id);
  const due = row && row.appointment_date === dayFromNow(0) && !isFuture(row.appointment_date, row.appointment_time) && ['scheduled', 'approved', 'confirmed', 'in_progress'].includes(row.status) && !row.trashed_at && !row.archived_at && !(row.is_follow_up && row.owner_confirmation_status !== 'confirmed');
  if (due) row.status = 'completed';
  logActivity(ctx, clinicId, 'checkout', 'checkout');
  const completed = due ? row.id : null;
  return { success: true, checkout: { success: true, pet_name: pet.name, owner_id: pet.owner_id, appointment_id: completed, visit_session_id: session.id, linked_appointment_id: session.appointment_id }, appointment: completed ? { id: completed, status: 'completed' } : null };
};

const addRecord = (args, ctx) => {
  if (!ctx.me.userId) return fail("refused");
  const clinicId = activeClinic(ctx);
  if (!clinicId) return fail("refused");
  const link = scannedBy(ctx.t, clinicId, args.p_pet_id);
  if (!link || link.archived_at) return fail("not_found");
  const session = openVisit(ctx.t, clinicId, args.p_pet_id);
  if (!session) return fail("refused");
  const record = { id: uuid(), pet_id: args.p_pet_id, clinic_id: clinicId, record_type: args.p_record_type, diagnosis: args.p_diagnosis, treatment: args.p_treatment ?? null, notes: args.p_notes ?? null, record_date: args.p_record_date ?? now().slice(0, 10), created_at: now(), visit_session_id: session.id };
  ctx.t._records.unshift(record);
  logActivity(ctx, clinicId, 'medical_record_added', 'Medical record added', `Added ${record.record_type} record for pet`);
  return ok({ record_id: record.id, visit_session_id: session.id, pet_id: record.pet_id, record_type: record.record_type });
};

const registerAttachment = (args, ctx) => {
  if (!ctx.me.userId) refuse(42501, "refused");
  const pet = petOf(ctx.t, args.p_pet_id) ?? refuse('P0001', "not_found");
  const clinicId = args.p_source_clinic_id;
  if (!clinicId) refuse(42501, "refused");
  const link = scannedBy(ctx.t, clinicId, pet.id);
  if (clinicOf(ctx.t, clinicId)?.status !== 'active' || !isStaffOf(ctx, clinicId) || !link || link.archived_at) refuse(42501, "refused");
  const session = openVisit(ctx.t, clinicId, pet.id) ?? refuse(42501, "refused");
  if (!ctx.t._records.some((r) => r.id === args.p_medical_record_id && r.pet_id === pet.id && r.clinic_id === clinicId && r.visit_session_id === session.id)) refuse(42501, "refused");
  if (!String(args.p_storage_path ?? '').startsWith(`${ctx.me.userId}/${pet.id}/`)) refuse('P0001', "refused");
  if (!CATEGORIES.includes(args.p_category) || !ATTACHMENT_TYPES.includes(args.p_mime_type) || !(args.p_size_bytes > 0 && args.p_size_bytes <= MAX_ATTACHMENT_BYTES)) refuse('P0001', "refused");
  if (!ctx.t._objects.some((o) => o.bucket === 'pet-medical-documents' && o.name === args.p_storage_path)) refuse(42501, "not_found");
  const row = { id: uuid(), pet_id: pet.id, medical_record_id: args.p_medical_record_id, visit_session_id: session.id, clinic_id: clinicId, category: args.p_category, original_filename: args.p_original_filename, storage_path: args.p_storage_path, mime_type: args.p_mime_type, size_bytes: args.p_size_bytes, owner_visible: args.p_owner_visible ?? true, uploaded_at: now() };
  ctx.t._attachments.push(row);
  return { success: true, id: row.id };
};

const recordWeight = ({ p_pet_id, p_visit_session_id, p_medical_record_id, p_weight_kg }, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!ctx.me.userId || !clinicId || !p_visit_session_id) refuse(42501, "refused");
  if (openVisit(ctx.t, clinicId, p_pet_id)?.id !== p_visit_session_id || !ctx.t._records.some((r) => r.id === p_medical_record_id && r.pet_id === p_pet_id && r.visit_session_id === p_visit_session_id)) refuse(42501, "refused");
  if (!(p_weight_kg > 0 && Number.isFinite(p_weight_kg))) refuse('22023', "refused");
  petOf(ctx.t, p_pet_id).weight = p_weight_kg;
  return null;
};

const updatePet = (args, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId || !scannedBy(ctx.t, clinicId, args.p_pet_id)) return fail("refused");
  const pet = petOf(ctx.t, args.p_pet_id);
  if (!pet) return fail("not_found");
  if (args.p_name != null && !(args.p_name.trim().length >= 1 && args.p_name.trim().length <= 70)) return fail("refused");
  for (const key of ['name', 'species', 'breed', 'age', 'color', 'weight', 'medical_history', 'image_url', 'status', 'owner_name']) if (args['p_' + key] != null) pet[key] = args['p_' + key];
  pet.updated_at = now();
  return ok({ ...pet });
};

const updateContact = (args, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  if (!scannedBy(ctx.t, clinicId, args.p_pet_id)) return fail("not_found");
  const pet = petOf(ctx.t, args.p_pet_id);
  for (const key of ['owner_phone', 'owner_email', 'owner_name']) if (args['p_' + key] != null) pet[key] = args['p_' + key];
  return { success: true, message: "refused" };
};

const archiving = (value, message) => ({ p_pet_id }, ctx) => {
  const link = scannedBy(ctx.t, callerClinic(ctx), p_pet_id);
  if (!link) return fail("refused");
  link.archived_at = value();
  return { success: true, message };
};
const bulkPets = (countKey, matches, apply) => ({ p_ids }, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  const links = (p_ids ?? []).map((id) => scannedBy(ctx.t, clinicId, id)).filter((link) => link && matches(link));
  links.forEach((link) => apply(ctx.t, link));
  return { success: true, [countKey]: links.length };
};
const forget = (t, link) => t._scanned.splice(t._scanned.indexOf(link), 1);
const removeFromHistory = ({ p_pet_id }, ctx) => {
  const link = scannedBy(ctx.t, callerClinic(ctx), p_pet_id);
  if (!link) return fail("refused");
  forget(ctx.t, link);
  return { success: true, message: "refused" };
};

const attachments = ({ p_pet_id }, ctx) => ctx.t._attachments.filter((a) => a.pet_id === p_pet_id && a.clinic_id === callerClinic(ctx));

const CORRECTION_DAYS = 7;
const sameVaccine = (a, b) => (a.vaccine_id ? a.vaccine_id === b.vaccine_id : !b.vaccine_id && a.custom_name === b.custom_name);
const createdAt = (row) => Date.parse(row.created_at ?? now());
const correctable = (t, clinicId, row) => row.administered_by_type === 'clinic' && row.administered_by_clinic_id === clinicId
  && Date.now() - createdAt(row) < CORRECTION_DAYS * 86400000
  && !t.pet_vaccinations.some((later) => later.id !== row.id && later.pet_id === row.pet_id && sameVaccine(row, later) && createdAt(later) > createdAt(row));

const correctDate = ({ p_vaccination_id, p_administered_at }, ctx) => {
  const clinicId = activeClinic(ctx);
  if (!clinicId) refuse(42501, "refused");
  const row = ctx.t.pet_vaccinations.find((v) => v.id === p_vaccination_id);
  if (!row || row.administered_by_type !== 'clinic' || row.administered_by_clinic_id !== clinicId || !scannedBy(ctx.t, clinicId, row.pet_id)) refuse(42501, "refused");
  if (!p_administered_at || p_administered_at > new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())) refuse('22023', "refused");
  if (!correctable(ctx.t, clinicId, row)) refuse('P0001', "refused");
  row.administered_at = p_administered_at;
  return { id: row.id, administered_at: row.administered_at, next_due_at: row.next_due_at ?? null };
};

export const vaccinationHistory = ({ p_pet_id }, ctx) => {
  const clinicId = activeClinic(ctx);
  if (!clinicId) refuse(42501, "refused");
  if (!scannedBy(ctx.t, clinicId, p_pet_id)) refuse(42501, "not_found");
  const checkedOut = (row) => ctx.t.pet_clinic_sessions.some((s) => s.id === row.qr_session_id && s.end_reason === 'checked_out');
  return ctx.t.pet_vaccinations
    .filter((v) => v.pet_id === p_pet_id && (v.administered_by_type === 'owner' || v.administered_by_clinic_id === clinicId || checkedOut(v)))
    .sort((a, b) => String(b.administered_at).localeCompare(String(a.administered_at)))
    .map((v) => ({ ...v, can_correct: correctable(ctx.t, clinicId, v) }))
    .map(({ administered_by_clinic_id, administered_by_user_id, qr_session_id, ...row }) => ({ ...row, vaccine: ctx.t.vaccine_catalog.find((c) => c.id === row.vaccine_id) ?? null }));
};

export const pets = {
  get_clinic_pets: ({ p_clinic_id, p_include_archived }, ctx) => {
    const clinicId = p_clinic_id ?? callerClinic(ctx);
    return isStaffOf(ctx, clinicId) ? ok(clinicPets(ctx, clinicId, p_include_archived)) : fail("refused");
  },
  lookup_pet_by_id: lookupById,
  lookup_pet_by_qr_token: lookupByQr,
  start_clinic_visit: startVisit,
  complete_visit: completeVisit,
  add_pet_medical_record: addRecord,
  aleef_register_medical_attachment: registerAttachment,
  aleef_list_medical_attachments: attachments,
  aleef_read_reviewed_medical_pdf: () => null,
  aleef_can_write_visit_medical: ({ p_pet_id, p_clinic_id }, ctx) => Boolean(isStaffOf(ctx, p_clinic_id) && openVisit(ctx.t, p_clinic_id, p_pet_id)),
  get_pet_medical_records: ({ p_pet_id }, ctx) => ok(ctx.t._records.filter((r) => r.pet_id === p_pet_id && scannedBy(ctx.t, callerClinic(ctx), p_pet_id))),
  record_clinic_visit_weight: recordWeight,
  update_clinic_pet: updatePet,
  update_pet_owner_contact: updateContact,
  archive_clinic_pet: archiving(now, "refused"),
  unarchive_clinic_pet: archiving(() => null, 'Pet unarchived'),
  bulk_archive_clinic_pets: bulkPets('archived_count', (link) => !link.archived_at, (_t, link) => { link.archived_at = now(); }),
  bulk_unarchive_clinic_pets: bulkPets('unarchived_count', (link) => link.archived_at, (_t, link) => { link.archived_at = null; }),
  bulk_remove_pets_from_clinic_history: bulkPets('deleted_count', (link) => link.archived_at, forget),
  remove_pet_from_clinic_history: removeFromHistory,
  get_clinic_pet_vaccinations: vaccinationHistory,
  correct_clinic_vaccination_date: correctDate,
};
