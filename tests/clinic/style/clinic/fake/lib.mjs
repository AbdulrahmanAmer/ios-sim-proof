import { createHash, randomUUID } from 'node:crypto';

export const CLINIC = 'c1111111-1111-4111-8111-111111111111';
export const SECOND_CLINIC = 'c2222222-2222-4222-8222-222222222222';
export const ORG = 'd0000000-0000-4000-8000-000000000001';
export const HQ_USER = 'e0000000-0000-4000-8000-000000000001';
export const PASSWORD = 'Dummy-Pass-1';
export const CLINIC_ROLES = ['owner', 'veterinarian', 'technician', 'receptionist', 'admin', 'viewer'];
export const CLOSED_STATUSES = ['cancelled', 'completed', 'no-show', 'rejected', 'declined', 'auto_cancelled'];

const HTTP_BY_CODE = { 42501: 403, 23505: 409, PGRST202: 404, 55000: 500, 40001: 500, XX000: 500 };

export class Refusal extends Error {
  constructor(code, message, status = HTTP_BY_CODE[code] ?? 400) {
    super(message);
    this.code = String(code);
    this.status = status;
  }
  get body() { return { code: this.code, message: this.message, details: null, hint: null }; }
}
export const refuse = (code, message) => { throw new Refusal(code, message); };
export const fail = (error, code) => ({ success: false, error, ...(code ? { code } : {}) });
export const ok = (data) => ({ success: true, ...(data === undefined ? {} : { data }) });

export const uuid = () => randomUUID();
export const now = () => new Date().toISOString();
export const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();
const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayFromNow = (days) => cairoDay.format(new Date(Date.now() + days * 86400000));
export const hex64 = () => (uuid() + uuid()).replace(/-/g, '');
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
export const lower = (value) => String(value ?? '').trim().toLowerCase();
export const blank = (value) => !String(value ?? '').trim();
export const emailShape = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? ''));

const cairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const isPast = (date, time) => {
  const parts = Object.fromEntries(cairo.formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${date} ${String(time).slice(0, 5)}` < `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
};
export const clock = (time) => { const [h, m = '00', s = '00'] = String(time).split(':'); return [h.padStart(2, '0'), m.padStart(2, '0'), s.padStart(2, '0')].join(':'); };

export const clinicOf = (t, id) => t.clinics.find((row) => row.id === id);
export const memberOf = (t, userId, clinicId) => t._members.find((row) => row.user_id === userId && row.clinic_id === clinicId && row.status === 'active');

export const isAdminOf = (ctx, clinicId) => ['owner', 'admin'].includes(memberOf(ctx.t, ctx.me.userId, clinicId)?.role);
export const isStaffOf = (ctx, clinicId) => Boolean(memberOf(ctx.t, ctx.me.userId, clinicId));
export const callerClinic = (ctx) => (ctx.me.active ? ctx.me.clinicId : null);
export const needClinic = (ctx, message = "refused") => callerClinic(ctx) ?? refuse(42501, message);
export const needOwnClinic = (ctx, clinicId, message) => {
  if (!clinicId || !isStaffOf(ctx, clinicId)) refuse(42501, message);
  return clinicId;
};
export const needAdmin = (ctx, clinicId, message) => {
  if (!clinicId || !isAdminOf(ctx, clinicId)) refuse(42501, message);
  return clinicId;
};
export const needOwner = (ctx, clinicId, message) => {
  if (memberOf(ctx.t, ctx.me.userId, clinicId)?.role !== 'owner') refuse(42501, message);
  return clinicId;
};
export const logActivity = (ctx, clinicId, type, title, description = '') => ctx.t._activity.unshift({ id: uuid(), clinic_id: clinicId, activity_type: type, title, description, user_id: ctx.me.userId, created_at: now() });
export const sendMail = (t, to, kind, data) => t._mail.push({ id: uuid(), to: lower(to), kind, at: now(), ...data });
