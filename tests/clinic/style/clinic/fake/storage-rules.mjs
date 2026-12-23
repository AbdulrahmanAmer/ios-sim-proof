import { isStaffOf } from './lib.mjs';
import { PICTURE_BUCKET, mayReadPicture } from './pictures.mjs';

export const PRIVATE_BUCKETS = ['pet-medical-documents', 'support-attachments', PICTURE_BUCKET];

export const callerOf = (authorization) => {
  try { return JSON.parse(Buffer.from(String(authorization ?? '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub ?? null; } catch { return null; }
};

const clinicOfObject = (t, name) => t._attachments.find((row) => row.storage_path === name)?.clinic_id ?? null;

export function storageAllowed(ctx, { method, mode, bucket, name, token, authorization }) {
  if (!PRIVATE_BUCKETS.includes(bucket)) return true;
  if (mode === 'sign' && (method === 'GET' || method === 'HEAD')) return Boolean(token);
  const caller = callerOf(authorization);
  if (!caller) return false;
  if (bucket === PICTURE_BUCKET) return mode !== 'public' && ['GET', 'HEAD'].includes(method) && mayReadPicture({ ...ctx, me: { ...ctx.me, userId: caller } }, name);
  if (bucket !== 'pet-medical-documents') return true;
  const clinicId = clinicOfObject(ctx.t, name);
  if (clinicId) return isStaffOf({ ...ctx, me: { ...ctx.me, userId: caller } }, clinicId);
  return !name || name.startsWith(caller + '/');
}
