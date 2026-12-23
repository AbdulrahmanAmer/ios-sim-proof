import { clock, clinicOf, isPast, now, uuid } from './lib.mjs';
import { change, clinicOfRow, dateOf, enlist, findAppointment, slotTaken, timeOf } from './appointments.mjs';
import { push } from './realtime.mjs';

const LIVES_MINUTES = 10;
const MOVABLE = ['pending', 'approved', 'confirmed', 'counter_proposed'];
const CANCELLABLE = ['pending', 'approved', 'confirmed'];
const NO_OFFER = { proposed_date: null, proposed_time: null, proposed_at: null, proposed_by: null, pre_proposal_status: null };

const good = (body) => ({ status: 200, body });
const said = (code, error, more = {}) => good({ success: false, code, error, ...more });
const raised = (message, code = 'P0001', status = 400) => ({ status, body: { code, message, details: null, hint: null } });
const rowsOf = (t) => [...new Map([...t._requests, ...t._appts].filter((row) => row.user_id).map((row) => [row.id, row])).values()];
const mine = (t, userId) => rowsOf(t).filter((row) => row.user_id === userId && !row.trashed_at);
const later = (...times) => times.filter(Boolean).sort().at(-1);

const enriched = (t, row) => ({
  id: row.id, pet_id: row.pet_id, clinic_id: clinicOfRow(row), user_id: row.user_id, membership_id: row.membership_id ?? null,
  appointment_date: dateOf(row), appointment_time: clock(timeOf(row)) + '+00', service_type: row.service_type, notes: row.notes ?? null, status: row.status,
  clinic_response_note: row.clinic_response_note ?? null, responded_at: row.responded_at ?? null, responded_by: null, created_at: row.created_at, updated_at: row.updated_at,
  clinic_name: clinicOf(t, clinicOfRow(row))?.name ?? null, pet_name: row.pet_name, pet_species: row.pet_species, owner_name: row.owner_name,
  is_follow_up: false, owner_confirmation_status: row.owner_confirmation_status ?? null, cancellation_reason: row.cancellation_reason ?? null,
  proposed_date: row.proposed_date ?? null, proposed_time: row.proposed_time ?? null, proposed_at: row.proposed_at ?? null, proposed_by: row.proposed_by ?? null, pre_proposal_status: row.pre_proposal_status ?? null,
});

const tellClinic = (row, type) => push({ topic: 'appointments:clinic_' + clinicOfRow(row), table: 'appointments', type, record: { id: row.id, clinic_id: clinicOfRow(row), status: row.status } });
const set = (t, row, patch) => { change(t, row.id, patch); tellClinic(row, 'UPDATE'); };

const noticeOf = (was, row) => {
  const moved = was.date !== dateOf(row) || was.time !== clock(timeOf(row));
  if (row.status === 'counter_proposed') return row.proposed_by === row.user_id ? null : 'counter_proposed_by_clinic';
  if (row.status === 'auto_cancelled') return 'appointment_auto_cancelled';
  if (row.status === 'cancelled') return row.cancellation_source === 'clinic' ? 'clinic_cancelled_appointment' : null;
  if (was.status === 'counter_proposed') {
    if (was.by !== row.user_id) return null;
    return moved ? 'reschedule_accepted_by_clinic' : 'reschedule_declined_by_clinic';
  }
  return { approved: 'appointment_approved', confirmed: 'appointment_approved', rejected: 'appointment_rejected', completed: 'appointment_completed' }[row.status] ?? null;
};

export function settle(t) {
  t._seen ??= {};
  t._told ??= [];
  for (const row of rowsOf(t)) {
    const was = t._seen[row.id];
    if (was && was.status !== row.status) {
      const type = noticeOf(was, row);
      if (type) t._told.unshift({ id: uuid(), profile_id: row.user_id, type, title: type, message: type, read: false, action_url: '/owner/appointments', data: { appointment_id: row.id, pet_name: row.pet_name, clinic_name: clinicOf(t, clinicOfRow(row))?.name ?? '', status_after: row.status }, created_at: now() });
    }
    t._seen[row.id] = { status: row.status, date: dateOf(row), time: clock(timeOf(row)), by: row.proposed_by ?? null };
  }
}

export function tick(t, at = Date.now()) {
  const ended = rowsOf(t).filter((row) => row.status === 'pending' && Date.parse(later(row.created_at, row.awaiting_clinic_since)) < at - LIVES_MINUTES * 60_000);
  for (const row of ended) set(t, row, { status: 'auto_cancelled', cancellation_reason: 'Auto-cancelled: No response within 10 minutes', cancellation_source: 'system', cancelled_at: now() });
  return ended.map((row) => row.id);
}

export const ownerSide = {
  get_user_appointments: (_args, { t, userId }) => good(mine(t, userId).map((row) => enriched(t, row)).sort((a, b) => (b.appointment_date + b.appointment_time).localeCompare(a.appointment_date + a.appointment_time))),
  get_clinic_availability: ({ p_clinic_id, p_date }, { t }) => good([...t._appts, ...t._requests].filter((row, at, all) => clinicOfRow(row) === p_clinic_id && dateOf(row) === p_date && !row.trashed_at && !['cancelled', 'completed', 'rejected', 'auto_cancelled', 'declined'].includes(row.status) && all.findIndex((other) => other.id === row.id) === at).map((row) => ({ appointment_time: clock(timeOf(row)) + '+00' }))),
  user_notifications: (_args, { t, userId }) => good((t._told ?? []).filter((notice) => notice.profile_id === userId)),
  book_appointment(args, { t, userId, pet }) {
    if (!pet || pet.owner_id !== userId) return raised("refused");
    if (slotTaken(t, args.p_clinic_id, args.p_appointment_date, args.p_appointment_time)) return raised("refused", '23505', 409);
    const row = {
      id: uuid(), clinic_id: args.p_clinic_id, user_id: userId, owner_id: userId, pet_id: pet.id, pet_name: pet.name, pet_species: pet.species, pet_breed: pet.breed, owner_name: pet.owner_name, owner_phone: '01000000000', owner_email: null,
      service_type: args.p_service_type ?? null, notes: args.p_notes ?? null, preferred_date: args.p_appointment_date, preferred_time_slot: clock(args.p_appointment_time), status: 'pending', subscription_active: true,
      ...NO_OFFER, created_at: now(), updated_at: now(),
    };
    t._requests.push(row);
    tellClinic(row, 'INSERT');
    return good([enriched(t, row)]);
  },
  cancel_appointment({ p_appointment_id }, { t, userId }) {
    const row = mine(t, userId).find(({ id, status }) => id === p_appointment_id && CANCELLABLE.includes(status));
    if (!row) return raised("not_found");
    set(t, row, { status: 'cancelled', cancellation_source: 'owner', cancelled_at: now(), cancelled_by: userId });
    return good([enriched(t, row)]);
  },
  owner_propose_reschedule({ p_appointment_id, p_proposed_date, p_proposed_time, p_note }, { t, userId }) {
    const row = findAppointment(t, p_appointment_id);
    if (!row) return said('NOT_FOUND', "not_found");
    if (row.user_id !== userId) return said('NOT_OWNER', "refused");
    if (!MOVABLE.includes(row.status)) return said('INVALID_STATUS', "refused", { current_status: row.status });
    if (isPast(p_proposed_date, p_proposed_time)) return said('PAST_SLOT', "refused");
    if (dateOf(row) === p_proposed_date && clock(timeOf(row)) === clock(p_proposed_time)) return said('SAME_SLOT', "refused");
    if (slotTaken(t, clinicOfRow(row), p_proposed_date, p_proposed_time, row.id)) return said('APPT_CONFLICT', "refused");
    set(t, row, { status: 'counter_proposed', pre_proposal_status: row.status === 'counter_proposed' ? row.pre_proposal_status ?? 'pending' : row.status, proposed_date: p_proposed_date, proposed_time: clock(p_proposed_time), proposed_at: now(), proposed_by: userId, clinic_response_note: p_note || (row.clinic_response_note ?? null) });
    return good({ success: true, appointment_id: row.id, new_status: 'counter_proposed', proposed_date: p_proposed_date, proposed_time: p_proposed_time });
  },
  owner_cancel_reschedule_request({ p_appointment_id }, { t, userId }) {
    const row = findAppointment(t, p_appointment_id);
    if (!row || row.user_id !== userId) return said('NOT_FOUND', "not_found");
    if (row.status !== 'counter_proposed' || row.proposed_by !== userId) return said('INVALID_STATUS', "refused", { current_status: row.status });
    const back = row.pre_proposal_status ?? 'pending';
    set(t, row, { ...NO_OFFER, status: back, ...(back === 'pending' ? { awaiting_clinic_since: now() } : {}) });
    return good({ success: true, appointment_id: row.id, new_status: back });
  },
  respond_to_counter_proposal({ p_request_id, p_action }, { t, userId }) {
    const row = findAppointment(t, p_request_id);
    if (!row) return said('NOT_FOUND', "not_found");
    if (row.status !== 'counter_proposed') return said('INVALID_STATUS', "refused", { current_status: row.status });
    if (row.user_id !== userId) return said('NOT_OWNER', "refused");
    if (row.proposed_by === userId) return said('NOT_ALLOWED', "refused");
    if (p_action === 'accept') {
      if (slotTaken(t, clinicOfRow(row), row.proposed_date, row.proposed_time, row.id)) return said('APPT_CONFLICT', "refused");
      const slot = { appointment_date: row.proposed_date, appointment_time: clock(row.proposed_time) };
      set(t, row, { ...slot, ...NO_OFFER, status: 'confirmed', owner_confirmation_status: 'confirmed' });
      enlist(t, row, slot);
      return good({ success: true, outcome: 'accepted' });
    }
    if (p_action !== 'decline') return said('INVALID_ACTION', "refused");
    const back = row.pre_proposal_status ?? 'pending';
    set(t, row, { ...NO_OFFER, status: back, ...(back === 'pending' ? { awaiting_clinic_since: now() } : {}) });
    return good({ success: true, outcome: 'reverted', reverted_to_status: back });
  },
};

export function asOwner(t, name, { userId, pet, args = {} }) {
  settle(t);
  const answer = Object.hasOwn(ownerSide, name) ? ownerSide[name](args, { t, userId, pet }) : raised('no owner answer for ' + name, 'PGRST202', 404);
  settle(t);
  return answer;
}
