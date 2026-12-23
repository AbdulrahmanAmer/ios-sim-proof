import { CLOSED_STATUSES, callerClinic, clock, dayFromNow, fail, isPast, isStaffOf, logActivity, memberOf, needClinic, now, ok, refuse, uuid } from './lib.mjs';

const OPEN_STATUSES = ['pending', 'approved', 'scheduled', 'confirmed', 'in_progress', 'counter_proposed'];

export const clinicOfRow = (row) => row.clinic_id ?? row.inferred_clinic_id;
const everyList = (t) => [t._appts, t._requests, t._followUps];
export const findAppointment = (t, id) => everyList(t).flat().find((row) => row.id === id);
export const dateOf = (row) => row.appointment_date ?? row.preferred_date;
export const timeOf = (row) => row.appointment_time ?? row.preferred_time_slot;

export const slotTaken = (t, clinicId, date, time, exceptId) => everyList(t).flat().some((row) =>
  row.id !== exceptId && clinicOfRow(row) === clinicId && !CLOSED_STATUSES.includes(row.status) && dateOf(row) === date && clock(timeOf(row)) === clock(time));

const conflict = () => fail("refused", 'APPT_CONFLICT');
const petSummary = ({ id, name, species, breed, owner_name, owner_phone }) => ({ id, name, species, breed, owner_name, owner_phone });

const create = (args, ctx) => {
  if (!ctx.me.userId) return fail("refused", 'NOT_AUTHENTICATED');
  const clinicId = args.p_clinic_id ?? callerClinic(ctx);
  if (!clinicId) return fail("refused", 'NO_CLINIC');
  if (!isStaffOf(ctx, clinicId)) return fail("refused", 'ACCESS_DENIED');
  if (isPast(args.p_appointment_date, args.p_appointment_time)) return fail("refused", 'PAST_TIME');
  if (slotTaken(ctx.t, clinicId, args.p_appointment_date, args.p_appointment_time)) return conflict();
  const pet = ctx.t._pets.find((p) => p.id === args.p_patient_id);
  if (!pet) return fail("not_found", 'PET_NOT_FOUND');
  const source = args.p_original_appointment_id && findAppointment(ctx.t, args.p_original_appointment_id);
  if (args.p_original_appointment_id && (!source || clinicOfRow(source) !== clinicId || (source.patient_id ?? source.pet_id) !== pet.id)) return fail("refused", 'INVALID_FOLLOW_UP_SOURCE');
  const row = { id: uuid(), clinic_id: clinicId, patient_id: pet.id, pet_id: pet.id, staff_id: null, appointment_date: args.p_appointment_date, appointment_time: clock(args.p_appointment_time), service_type: args.p_service_type, status: 'scheduled', notes: args.p_notes ?? null, is_follow_up: Boolean(args.p_is_follow_up), owner_confirmation_status: args.p_is_follow_up ? 'pending' : null, created_at: now(), updated_at: now(), inferred_clinic_id: clinicId, pet: petSummary(pet) };
  ctx.t._appts.push(row);
  if (row.is_follow_up) ctx.t._followUps.push(followUp(row, pet, source));
  return ok({ id: row.id });
};

const followUp = (row, pet, source) => ({ ...row, pet_name: pet.name, pet_species: pet.species, pet_breed: pet.breed, owner_name: pet.owner_name, owner_id: pet.owner_id, owner_phone: pet.owner_phone, owner_confirmation_status: 'pending', owner_confirmation_at: null, owner_decline_reason: null, original_appointment_id: source?.id ?? null, original_appointment_date: source?.appointment_date ?? null, original_appointment_time: source?.appointment_time ?? null, original_service_type: source?.service_type ?? null, cancelled_at: null, archived_at: null, followup_nudge_last_sent_at: null });

const copies = (t, id) => everyList(t).flat().filter((row) => row.id === id);
export const change = (t, id, patch) => copies(t, id).forEach((row) => Object.assign(row, patch, { updated_at: now() }));

const update = (args, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  const row = findAppointment(ctx.t, args.p_appointment_id);
  if (!row || clinicOfRow(row) !== clinicId) return fail("not_found");
  if (row.is_follow_up !== false && ctx.t._followUps.some((f) => f.id === row.id) && (row.archived_at || row.trashed_at || !OPEN_STATUSES.includes(row.status))) return { success: false, error: "refused", code: 'INVALID_STATUS', current_status: row.status };
  const moved = args.p_appointment_date != null || args.p_appointment_time != null;
  const date = args.p_appointment_date ?? dateOf(row);
  const time = clock(args.p_appointment_time ?? timeOf(row));
  const status = args.p_status ?? row.status;
  if (moved && !CLOSED_STATUSES.includes(status) && isPast(date, time)) return fail("refused", 'PAST_TIME');
  if (moved && slotTaken(ctx.t, clinicId, date, time, row.id)) return fail("refused", 'APPT_CONFLICT');
  const patch = { appointment_date: date, appointment_time: time, status };
  if (args.p_patient_id) {
    const pet = ctx.t._pets.find((p) => p.id === args.p_patient_id) ?? refuse(23503, "not_found");
    Object.assign(patch, { patient_id: pet.id, pet_id: pet.id, pet: petSummary(pet) });
  }
  for (const [argument, column] of [['p_service_type', 'service_type'], ['p_notes', 'notes']]) if (args[argument] != null) patch[column] = args[argument];
  if (status === 'cancelled') Object.assign(patch, { cancelled_at: now(), cancellation_reason: args.p_cancellation_reason ?? null, cancellation_source: args.p_cancellation_source ?? 'clinic' });
  if (status === 'no-show') Object.assign(patch, { no_show_reason: args.p_no_show_reason ?? null });
  if (moved) patch.owner_confirmation_status = 'pending';
  change(ctx.t, row.id, patch);
  return ok({ id: row.id, status, appointment_date: date, appointment_time: time });
};

const DATE_SHAPE = /^\d{4}-\d\d-\d\d$/;
const TIME_SHAPE = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const badSlot = (date, time) => (!DATE_SHAPE.test(date) || Number.isNaN(Date.parse(date)) ? fail("refused", 'INVALID_DATE') : !TIME_SHAPE.test(time) ? fail("refused", 'INVALID_TIME') : null);

export const enlist = (t, row, slot) => {
  const pet = t._pets.find((p) => p.id === row.pet_id);
  if (!t._appts.some((a) => a.id === row.id)) t._appts.push({ id: row.id, clinic_id: clinicOfRow(row), inferred_clinic_id: clinicOfRow(row), patient_id: row.pet_id, pet_id: row.pet_id, staff_id: null, ...slot, service_type: row.service_type, status: 'confirmed', notes: row.notes, created_at: row.created_at, updated_at: now(), pet: pet && petSummary(pet), ...(row.user_id ? { user_id: row.user_id, pet_name: row.pet_name, pet_species: row.pet_species, owner_name: row.owner_name } : {}) });
};

const respond = (args, ctx) => {
  const action = args.p_action;
  if (!['approve', 'reject', 'counter_propose'].includes(action)) return fail("refused", 'INVALID_ACTION');
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused", 'NO_CLINIC');
  const row = findAppointment(ctx.t, args.p_request_id);
  if (!row) return fail("not_found", 'NOT_FOUND');
  if (clinicOfRow(row) !== clinicId) return fail("refused", 'ACCESS_DENIED');
  if (row.status !== 'pending') return { success: false, error: "refused", code: 'ALREADY_HANDLED', current_status: row.status };
  const done = (outcome) => ({ success: true, action: outcome, request_id: row.id });
  const taken = (date, time) => slotTaken(ctx.t, clinicId, date, time, row.id);
  if (action === 'reject') {
    change(ctx.t, row.id, { status: 'rejected', cancellation_reason: args.p_rejection_reason ?? 'Rejected by clinic', cancelled_at: now(), cancelled_by: ctx.me.userId, cancellation_source: 'clinic', responded_at: now() });
    return done('rejected');
  }
  if (action === 'counter_propose') {
    const { p_proposed_date: date, p_proposed_time: time } = args;
    if (date == null || time == null) return fail("refused", 'MISSING_PROPOSAL');
    const bad = badSlot(date, time);
    if (bad) return bad;
    if (isPast(date, clock(time))) return fail("refused", 'PAST_TIME');
    if (taken(date, time)) return fail("refused", 'APPT_CONFLICT');
    change(ctx.t, row.id, { status: 'counter_proposed', pre_proposal_status: 'pending', proposed_date: date, proposed_time: clock(time), proposed_at: now(), proposed_by: ctx.me.userId, responded_at: now() });
    return done('counter_proposed');
  }
  if (!row.pet_id) return fail("refused", 'MISSING_PET');
  const chosen = args.p_approved_date != null && args.p_approved_time != null;
  const bad = chosen && badSlot(args.p_approved_date, args.p_approved_time);
  if (bad) return bad;
  const date = chosen ? args.p_approved_date : dateOf(row);
  const time = clock(chosen ? args.p_approved_time : timeOf(row));
  if (isPast(date, time)) return fail("refused", 'PAST_TIME');
  if (chosen && taken(date, time)) return fail("refused", 'APPT_CONFLICT');
  change(ctx.t, row.id, { status: 'confirmed', approved_date: date, approved_time: time, assigned_staff_id: args.p_assigned_staff_id ?? null, responded_at: now() });
  enlist(ctx.t, row, { staff_id: args.p_assigned_staff_id ?? null, appointment_date: date, appointment_time: time });
  if (!ctx.t._scanned.some((s) => s.clinic_id === clinicId && s.pet_id === row.pet_id)) ctx.t._scanned.push({ clinic_id: clinicId, pet_id: row.pet_id, archived_at: null });
  return done('approved');
};

const counterResponse = ({ p_request_id, p_action }, ctx) => {
  if (!ctx.me.userId) return fail("refused", 'NOT_AUTHENTICATED');
  const row = findAppointment(ctx.t, p_request_id);
  if (!row) return fail("not_found", 'NOT_FOUND');
  if (row.status !== 'counter_proposed') return { success: false, error: "refused", code: 'INVALID_STATUS', current_status: row.status };
  if (!memberOf(ctx.t, ctx.me.userId, clinicOfRow(row))) return fail("refused", 'NOT_OWNER');
  if (!row.proposed_by || row.proposed_by !== (row.owner_id ?? row.user_id)) return fail("refused", 'NOT_ALLOWED');
  const clear = { proposed_date: null, proposed_time: null, proposed_at: null, proposed_by: null };
  if (p_action === 'accept') {
    if (slotTaken(ctx.t, clinicOfRow(row), row.proposed_date, row.proposed_time, row.id)) return fail("refused", 'APPT_CONFLICT');
    change(ctx.t, row.id, { ...clear, status: 'confirmed', appointment_date: row.proposed_date, appointment_time: clock(row.proposed_time), owner_confirmation_status: 'confirmed' });
    return { success: true, outcome: 'accepted' };
  }
  if (p_action !== 'decline') return fail("refused", 'INVALID_ACTION');
  const reverted = row.pre_proposal_status ?? 'pending';
  change(ctx.t, row.id, { ...clear, status: reverted, pre_proposal_status: null, ...(reverted === 'pending' ? { awaiting_clinic_since: now() } : {}) });
  return { success: true, outcome: 'reverted', reverted_to_status: reverted };
};

const propose = ({ p_appointment_id, p_proposed_date, p_proposed_time, p_note }, ctx) => {
  if (!ctx.me.userId) return fail("refused", 'NOT_AUTHENTICATED');
  const row = findAppointment(ctx.t, p_appointment_id);
  if (!row) return fail("not_found", 'NOT_FOUND');
  if (!memberOf(ctx.t, ctx.me.userId, clinicOfRow(row))) return fail("refused", 'NOT_CLINIC_STAFF');
  if (!OPEN_STATUSES.includes(row.status)) return { success: false, code: 'INVALID_STATUS', error: "refused", current_status: row.status };
  const time = clock(p_proposed_time);
  if (isPast(p_proposed_date, time)) return fail("refused", 'PAST_SLOT');
  if (dateOf(row) === p_proposed_date && clock(timeOf(row)) === time) return fail("refused", 'SAME_SLOT');
  if (everyList(ctx.t).flat().some((other) => other.id !== row.id && clinicOfRow(other) === clinicOfRow(row) && dateOf(other) === p_proposed_date && clock(timeOf(other)) === time && ['pending', 'approved', 'scheduled', 'confirmed', 'counter_proposed'].includes(other.status))) return fail("refused", 'APPT_CONFLICT');
  change(ctx.t, row.id, { pre_proposal_status: row.status === 'counter_proposed' ? row.pre_proposal_status : row.status, status: 'counter_proposed', proposed_date: p_proposed_date, proposed_time: time, proposed_by: ctx.me.userId, proposed_at: now(), clinic_response_note: p_note || null });
  return { success: true, appointment_id: row.id, new_status: 'counter_proposed', proposed_date: p_proposed_date, proposed_time: time };
};

const rebook = ({ p_original_appointment_id, p_new_date, p_new_time, p_notes }, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  if (!/^\d{4}-\d\d-\d\d$/.test(p_new_date ?? '') || !/^\d\d?:\d\d/.test(p_new_time ?? '')) return fail("refused", 'INVALID_DATETIME');
  if (isPast(p_new_date, clock(p_new_time))) return fail("refused", 'PAST_TIME');
  const original = findAppointment(ctx.t, p_original_appointment_id);
  if (!original || clinicOfRow(original) !== clinicId) return fail("not_found");
  const pet = ctx.t._pets.find((p) => p.id === (original.patient_id ?? original.pet_id));
  if (!pet) return fail("not_found");
  if (everyList(ctx.t).flat().some((row) => row.staff_id === ctx.me.userId && dateOf(row) === p_new_date && clock(timeOf(row)) === clock(p_new_time) && !CLOSED_STATUSES.includes(row.status))) return fail("refused", 'APPT_CONFLICT');
  const row = { id: uuid(), clinic_id: clinicId, inferred_clinic_id: clinicId, patient_id: pet.id, pet_id: pet.id, staff_id: ctx.me.userId, appointment_date: p_new_date, appointment_time: clock(p_new_time), service_type: original.service_type, notes: p_notes ?? original.notes, status: 'scheduled', is_follow_up: true, owner_confirmation_status: 'pending', created_at: now(), updated_at: now(), pet: petSummary(pet) };
  ctx.t._appts.push(row);
  ctx.t._followUps.push(followUp(row, pet, original));
  logActivity(ctx, clinicId, 'followup_rebooked', 'followup_rebooked');
  return ok({ new_appointment_id: row.id, pet_id: pet.id, date: p_new_date, time: p_new_time });
};

const nudge = ({ p_appointment_id }, ctx) => {
  const row = findAppointment(ctx.t, p_appointment_id);
  if (!row || clinicOfRow(row) !== callerClinic(ctx)) return fail("not_found", 'NOT_FOUND');
  if (!OPEN_STATUSES.includes(row.status) || row.owner_confirmation_status !== 'pending') return fail("refused", 'INVALID_STATUS');
  if (row.followup_nudge_last_sent_at && Date.now() - Date.parse(row.followup_nudge_last_sent_at) < 86400000) return fail("refused", 'TOO_SOON');
  change(ctx.t, row.id, { followup_nudge_last_sent_at: now() });
  return { success: true, appointment_id: row.id, push_status: 'sent', push_log_status: 'recorded' };
};

const viewed = ({ p_request_id }, ctx) => {
  if (!ctx.me.userId) refuse('P0001', "refused");
  if (!ctx.t._views.includes(p_request_id)) ctx.t._views.push(p_request_id);
  return null;
};

const resolveUnattended = ({ p_appointment_id }, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  const row = findAppointment(ctx.t, p_appointment_id);
  if (!row || clinicOfRow(row) !== clinicId || row.unattended_resolved_at) return fail("not_found");
  change(ctx.t, row.id, { unattended_resolved_at: now() });
  return { success: true };
};

const ownRow = (ctx, id) => {
  const row = findAppointment(ctx.t, id);
  return row && isStaffOf(ctx, clinicOfRow(row)) ? row : null;
};
const noAccess = () => fail("refused");
const marking = (patch, message) => ({ p_appointment_id }, ctx) => {
  if (!ownRow(ctx, p_appointment_id)) return noAccess();
  change(ctx.t, p_appointment_id, patch());
  return { success: true, message };
};
const bulk = (countKey, matches, patch) => ({ p_ids }, ctx) => {
  const clinicId = callerClinic(ctx);
  if (!clinicId) return fail("refused");
  const ids = (p_ids ?? []).filter((id) => { const row = findAppointment(ctx.t, id); return row && clinicOfRow(row) === clinicId && matches(row); });
  ids.forEach((id) => change(ctx.t, id, patch()));
  return { success: true, [countKey]: ids.length };
};

const visible = (ctx, rows) => (ctx.me.active ? rows.filter((row) => clinicOfRow(row) === ctx.me.clinicId && !row.trashed_at) : []);
const listed = (rows, includeArchived) => rows.filter((row) => includeArchived || !row.archived_at);

export const appointments = {
  get_clinic_appointments: ({ p_date, p_include_archived }, ctx) => ok(listed(visible(ctx, ctx.t._appts), p_include_archived).filter((row) => !p_date || row.appointment_date === p_date)),
  get_appointment_requests: ({ p_status }, ctx) => ok(visible(ctx, ctx.t._requests).filter((row) => !p_status || row.status === p_status)),
  get_clinic_follow_ups: ({ p_include_archived, p_include_cancelled }, ctx) => ok(listed(visible(ctx, ctx.t._followUps), p_include_archived).filter((row) => p_include_cancelled || row.status !== 'cancelled')),
  list_unattended_appointments: (_args, ctx) => visible(ctx, ctx.t._appts).filter((row) => OPEN_STATUSES.includes(row.status) && row.appointment_date < dayFromNow(0) && !row.unattended_resolved_at),
  create_clinic_appointment: create,
  update_clinic_appointment: update,
  respond_to_appointment_request: respond,
  respond_to_counter_proposal: counterResponse,
  clinic_propose_reschedule: propose,
  rebook_follow_up: rebook,
  nudge_followup_owner: nudge,
  mark_request_viewed: viewed,
  resolve_unattended_appointment: resolveUnattended,
  archive_clinic_appointment: marking(() => ({ archived_at: now() }), "refused"),
  unarchive_clinic_appointment: marking(() => ({ archived_at: null }), 'Appointment unarchived'),
  delete_clinic_appointment: marking(() => ({ trashed_at: now() }), "refused"),
  bulk_archive_clinic_appointments: bulk('archived_count', (row) => !row.archived_at, () => ({ archived_at: now() })),
  bulk_unarchive_clinic_appointments: bulk('unarchived_count', (row) => row.archived_at, () => ({ archived_at: null })),
  bulk_delete_clinic_appointments: bulk('deleted_count', (row) => row.archived_at, () => ({ trashed_at: now() })),
};
