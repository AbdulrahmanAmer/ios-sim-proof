import { ORG, clinicOf, emailShape, lower, memberOf, now, refuse, uuid } from './lib.mjs';
import { saveDraft } from './signup.mjs';
import { inviteStaff } from './staff.mjs';

export const draftBranch = (branchId, name, order, extra = {}) => ({ organization_id: ORG, branch_id: branchId, display_name: name, address: null, latitude: null, longitude: null, display_order: order, clinic_id: null, ...extra });

const orgOwner = (ctx, organizationId, message) => {
  const org = ctx.t._orgs.find((row) => row.id === organizationId);
  if (!org || memberOf(ctx.t, ctx.me.userId, org.registration_clinic_id)?.role !== 'owner') refuse(42501, message);
  return org;
};
const branchOf = (ctx, organizationId, branchId) => ctx.t._branches.find((row) => row.organization_id === organizationId && row.branch_id === branchId);

const setup = ({ p_clinic_id }, ctx) => {
  if (memberOf(ctx.t, ctx.me.userId, p_clinic_id)?.role !== 'owner') refuse(42501, "refused");
  const org = ctx.t._orgs.find((row) => row.registration_clinic_id === p_clinic_id);
  return ctx.t._branches.filter((row) => row.organization_id === org?.id).sort((a, b) => a.display_order - b.display_order)
    .map(({ clinic_id, ...row }) => ({ ...row, profile_prepared: Boolean(clinic_id) }));
};

const configure = ({ p_organization_id, p_branch_id, p_address, p_latitude, p_longitude }, ctx) => {
  orgOwner(ctx, p_organization_id, "refused");
  const address = String(p_address ?? '').trim();
  if (!address || address.length > 500 || p_latitude == null || p_longitude == null || Math.abs(p_latitude) > 90 || Math.abs(p_longitude) > 180) refuse('23514', "refused");
  const branch = branchOf(ctx, p_organization_id, p_branch_id);
  if (!branch || branch.clinic_id) refuse('55000', "refused");
  Object.assign(branch, { address, latitude: p_latitude, longitude: p_longitude });
  return null;
};

const prepare = (args, ctx) => {
  const org = orgOwner(ctx, args.p_organization_id, "refused");
  const anchor = clinicOf(ctx.t, org.registration_clinic_id);
  if (anchor.status !== 'active') refuse('55000', "refused");
  const branch = branchOf(ctx, org.id, args.p_branch_id) ?? refuse('55000', "refused");
  if (branch.clinic_id) return branch.clinic_id;
  const limits = [['p_phone', 40], ['p_working_days', 250], ['p_working_hours', 250], ['p_governorate', 100]];
  if (!branch.address || branch.latitude == null || limits.some(([key, max]) => !String(args[key] ?? '').trim() || String(args[key]).trim().length > max)) refuse('23514', "refused");
  if (branch.display_order === 1) branch.clinic_id = anchor.id;
  else {
    branch.clinic_id = uuid();
    ctx.t.clinics.push({ ...anchor, id: branch.clinic_id, name: branch.display_name, address: branch.address, phone: args.p_phone.trim(), governorate: args.p_governorate.trim(), working_days: args.p_working_days.trim(), working_hours: args.p_working_hours.trim(), status: 'pending', logo_path: null });
  }
  return branch.clinic_id;
};

const additionalBranch = (ctx, organizationId, branchId, message) => {
  const org = orgOwner(ctx, organizationId, message);
  const branch = branchOf(ctx, organizationId, branchId);
  if (!branch?.clinic_id || branch.display_order < 2) refuse(42501, message);
  return { org, clinic: clinicOf(ctx.t, branch.clinic_id) };
};
const hasManager = (ctx, clinicId) => ctx.t._members.some((m) => m.clinic_id === clinicId && m.role === 'admin' && m.status === 'active');

const activation = ({ p_organization_id, p_branch_id }, ctx) => {
  const { clinic } = additionalBranch(ctx, p_organization_id, p_branch_id, "refused");
  if (clinic.status === 'active') return 'active';
  if (clinic.status !== 'pending') return 'unavailable';
  return hasManager(ctx, clinic.id) ? 'ready' : 'awaiting_manager';
};

const activate = ({ p_organization_id, p_branch_id }, ctx) => {
  const { clinic } = additionalBranch(ctx, p_organization_id, p_branch_id, "refused");
  if (clinic.status === 'active') return clinic.id;
  if (clinic.status !== 'pending' || !hasManager(ctx, clinic.id)) refuse('55000', "refused");
  Object.assign(clinic, { status: 'active', updated_at: now() });
  return clinic.id;
};

const inviteManager = ({ p_organization_id, p_branch_id, p_email }, ctx) => {
  const { clinic } = additionalBranch(ctx, p_organization_id, p_branch_id, "refused");
  const email = lower(p_email);
  if (!emailShape(email) || email.length > 254) refuse('22023', "refused");
  if (ctx.t._members.some((m) => m.clinic_id === clinic.id && m.status === 'active' && lower(m.email) === email)) return { success: false, error: "refused" };
  return inviteStaff({ p_email: email, p_role: 'staff', p_clinic_id: clinic.id, p_profile_role: 'admin' }, ctx, { branchOwner: true });
};

const saveAddendum = ({ p_organization_id, p_draft_id, p_language, p_branches, p_annex_a }, ctx) => {
  const org = orgOwner(ctx, p_organization_id, "refused");
  if (!Array.isArray(p_branches) || p_branches.length < 1 || p_branches.length > 20) refuse('23514', "refused");
  if (ctx.t._branches.some((b) => b.organization_id === org.id && p_branches.some((n) => n.id === b.branch_id || lower(n.name) === lower(b.display_name)))) refuse('23514', "refused");
  return saveDraft({
    p_draft_id, p_language, p_channel: 'clinic_self_service', p_annex_a,
    p_clinic_details: { ...org.details, registration_email: ctx.me.email, addendum_organization_id: org.id, covered_branches: p_branches.map((b) => b.name).join(' · '), covered_branch_entries: p_branches, excluded_branches: '' },
  }, ctx);
};

const enroll = ({ p_organization_id, p_packet_id }, ctx) => {
  const org = orgOwner(ctx, p_organization_id, "refused");
  const packet = ctx.t._packets.find((p) => p.id === p_packet_id && p.owner === ctx.me.userId && p.details.addendum_organization_id === org.id) ?? refuse(42501, "refused");
  if (ctx.t._branches.some((b) => b.addendum_packet_id === packet.id)) return packet.id;
  const entries = packet.details.covered_branch_entries;
  if (!packet.completed_at || !entries?.length) refuse('23514', "refused");
  if (ctx.t._branches.some((b) => b.organization_id === org.id && entries.some((e) => e.id === b.branch_id || lower(e.name) === lower(b.display_name)))) refuse('23514', "refused");
  let order = Math.max(0, ...ctx.t._branches.filter((b) => b.organization_id === org.id).map((b) => b.display_order));
  for (const entry of entries) ctx.t._branches.push(draftBranch(entry.id, entry.name, ++order, { addendum_packet_id: packet.id }));
  return packet.id;
};

export const branches = {
  aleef_get_clinic_branch_setup: setup,
  aleef_configure_clinic_branch_draft: configure,
  aleef_prepare_clinic_branch_profile: prepare,
  aleef_get_clinic_branch_activation: activation,
  aleef_activate_clinic_branch: activate,
  aleef_invite_clinic_branch_manager: inviteManager,
  aleef_save_clinic_branch_addendum_draft: saveAddendum,
  aleef_enroll_signed_clinic_branch_addendum: enroll,
};
