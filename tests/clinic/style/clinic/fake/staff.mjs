import { CLINIC_ROLES, Refusal, emailShape, fail, inDays, isAdminOf, logActivity, lower, memberOf, needAdmin, needOwnClinic, now, ok, refuse, sendMail, uuid } from './lib.mjs';


const STAFF_ROLES = ['admin', 'veterinarian', 'technician', 'receptionist', 'viewer'];
const RETRY_WAIT_MS = 600000;

export const inviteStaff = ({ p_email, p_role = 'staff', p_clinic_id, p_profile_role = null }, ctx, { branchOwner = false } = {}) => {
  if (!ctx.me.userId) return fail("refused");
  if (!p_clinic_id) return fail("refused");
  if (!isAdminOf(ctx, p_clinic_id) && !branchOwner) return fail("refused");
  const email = lower(p_email);
  if (ctx.t._invites.some((i) => i.clinic_id === p_clinic_id && i.email === email && i.status === 'pending')) return fail("refused");
  const invite = { id: uuid(), email, clinic_id: p_clinic_id, membership_role: p_role ?? 'staff', profile_role: p_profile_role, status: 'pending', invited_by: ctx.me.userId, created_at: now(), retried_at: null };
  ctx.t._invites.push(invite);
  sendMail(ctx.t, email, 'staff_invite', { invite_id: invite.id });
  return { success: true, data: { id: invite.id, emailed: true } };
};

const clinicName = (t, id) => t.clinics.find((c) => c.id === id)?.name ?? null;

const pendingInvites = (_args, ctx) => ok(ctx.t._invites.filter((i) => i.status === 'pending' && i.email === lower(ctx.me.email)).map((i) => ({ id: i.id, clinic_id: i.clinic_id, clinic_name: clinicName(ctx.t, i.clinic_id), email: i.email, role: i.profile_role ?? i.membership_role, profile_role: i.profile_role, membership_role: i.membership_role, created_at: i.created_at })));

const acceptInvite = ({ p_invite_id }, ctx) => {
  if (!ctx.me.userId) return fail("refused");
  const invite = ctx.t._invites.find((i) => i.id === p_invite_id && i.status === 'pending' && i.email === lower(ctx.me.email));
  if (!invite) return fail("not_found", 'invite_unavailable');
  const role = invite.profile_role || invite.membership_role || 'technician';
  const current = ctx.t._members.find((m) => m.user_id === ctx.me.userId && m.clinic_id === invite.clinic_id);
  if (current) Object.assign(current, { role, status: 'active' });
  else ctx.t._members.push({ id: uuid(), user_id: ctx.me.userId, clinic_id: invite.clinic_id, role, status: 'active', accepted_at: now(), created_at: now(), full_name: ctx.me.name, email: invite.email, phone: null, avatar_url: null, job_title: invite.profile_role });
  delete ctx.t._people[ctx.me.userId];
  delete ctx.t._removed[ctx.me.userId];
  Object.assign(invite, { status: 'accepted', accepted_at: now() });
  return { success: true, data: { clinic_id: invite.clinic_id, role } };
};

const revokeInvite = ({ p_invite_id }, ctx) => {
  const invite = ctx.t._invites.find((i) => i.id === p_invite_id);
  if (!invite) return { success: false, code: 'NOT_FOUND' };
  if (!isAdminOf(ctx, invite.clinic_id)) return { success: false, code: 'FORBIDDEN' };
  if (invite.status !== 'pending') return { success: false, code: 'NOT_PENDING' };
  Object.assign(invite, { status: 'revoked', revoked_at: now() });
  return { success: true };
};

const retryInvite = ({ p_invite_id }, ctx) => {
  const invite = ctx.t._invites.find((i) => i.id === p_invite_id && i.status === 'pending' && i.invited_by === ctx.me.userId);
  if (!invite) return { status: 'unavailable' };
  if (Date.now() - Date.parse(invite.retried_at ?? invite.created_at) < RETRY_WAIT_MS) return { status: 'cooldown' };
  invite.retried_at = now();
  sendMail(ctx.t, invite.email, 'staff_invite', { invite_id: invite.id });
  return { status: 'queued' };
};

const adminMembership = (ctx, id) => {
  const member = ctx.t._members.find((m) => m.id === id);
  if (!ctx.me.userId) return { error: fail("refused") };
  if (!member) return { error: fail("not_found") };
  if (!isAdminOf(ctx, member.clinic_id)) return { error: fail("refused") };
  return { member };
};
const removeMember = ({ p_membership_id }, ctx) => {
  const { member, error } = adminMembership(ctx, p_membership_id);
  if (error) return error;
  ctx.t._members.splice(ctx.t._members.indexOf(member), 1);
  ctx.t._removed[member.user_id] = true;
  return { success: true };
};
const updateRole = ({ p_membership_id, p_role }, ctx) => {
  const { member, error } = adminMembership(ctx, p_membership_id);
  if (error) return error;
  if (!CLINIC_ROLES.includes(p_role)) return fail("refused");
  member.role = p_role;
  return { success: true, data: { ...member } };
};

const memberships = ({ p_clinic_id }, ctx) => {
  const clinicId = p_clinic_id ?? ctx.me.clinicId;
  if (!memberOf(ctx.t, ctx.me.userId, clinicId)) return fail("refused");
  return ok(ctx.t._members.filter((m) => m.clinic_id === clinicId));
};
const invites = ({ p_clinic_id }, ctx) => (isAdminOf(ctx, p_clinic_id ?? ctx.me.clinicId) ? ctx.t._invites.filter((i) => i.clinic_id === (p_clinic_id ?? ctx.me.clinicId) && i.status === 'pending') : []);

const MANAGED_NAME = /^[a-z0-9][a-z0-9._-]{2,47}$/;
const managedScope = (ctx, clinicId) => {
  const role = memberOf(ctx.t, ctx.me.userId, clinicId)?.role;
  return ['owner', 'admin'].includes(role) ? role : null;
};

const assignUsername = ({ p_clinic_id, p_user_id, p_username }, ctx) => {
  const unavailable = () => refuse(42501, "refused");
  if (!ctx.me.userId || p_user_id === ctx.me.userId) unavailable();
  const target = memberOf(ctx.t, p_user_id, p_clinic_id);
  if (!target || target.role === 'owner') unavailable();
  const mine = ctx.t._members.filter((m) => m.user_id === ctx.me.userId && m.status === 'active');
  const owned = mine.filter((m) => m.role === 'owner').map((m) => m.clinic_id);
  const managed = [...owned];
  if (target.role !== 'admin' && memberOf(ctx.t, ctx.me.userId, p_clinic_id)?.role === 'admin') managed.push(p_clinic_id);
  const outside = ctx.t._members.some((m) => m.user_id === p_user_id && m.status === 'active' && (m.role === 'owner' || !managed.includes(m.clinic_id) || (m.role === 'admin' && !owned.includes(m.clinic_id))));
  if (!managed.includes(p_clinic_id) || outside) unavailable();
  const name = lower(p_username);
  if (!MANAGED_NAME.test(name)) refuse('22023', "refused");
  ctx.t._usernames[p_user_id] ??= Object.values(ctx.t._usernames).includes(name) ? undefined : name;
  if (ctx.t._usernames[p_user_id] !== name) refuse('23505', "refused");
  return name;
};

const inviteManaged = ({ p_clinic_id, p_username, p_work_email, p_staff_role }, ctx) => {
  const unavailable = () => refuse(42501, "refused");
  const role = managedScope(ctx, p_clinic_id);
  if (!role || !STAFF_ROLES.includes(p_staff_role) || (p_staff_role === 'admin' && role !== 'owner')) unavailable();
  const name = lower(p_username);
  const email = lower(p_work_email);
  if (!MANAGED_NAME.test(name) || !emailShape(email) || email.length > 254) refuse('22023', "refused");
  const roster = ctx.t._managed.find((m) => m.work_email === email);
  if (roster && (roster.clinic_id !== p_clinic_id || roster.username !== name || roster.staff_role !== p_staff_role || roster.state !== 'invited')) unavailable();
  if (roster) {
    const prior = ctx.t._invites.find((i) => i.id === roster.invite_id);
    if (!prior || (prior.status === 'pending' && roster.expires_at > now())) unavailable();
    if (prior.status === 'pending') Object.assign(prior, { status: 'revoked', revoked_at: now() });
  }
  if (ctx.t._invites.some((i) => i.email === email && i.status === 'pending') || Object.values(ctx.t._usernames).includes(name) || ctx.t._accounts.some((a) => a.email === email)) unavailable();
  const invite = { id: uuid(), email, clinic_id: p_clinic_id, membership_role: 'staff', profile_role: p_staff_role, status: 'pending', invited_by: ctx.me.userId, created_at: now(), retried_at: null };
  ctx.t._invites.push(invite);
  const row = roster ?? { id: uuid(), clinic_id: p_clinic_id, username: name, work_email: email, staff_role: p_staff_role, state: 'invited', user_id: null };
  if (!roster) ctx.t._managed.push(row);
  Object.assign(row, { invite_id: invite.id, expires_at: inDays(1) });
  sendMail(ctx.t, email, 'managed_staff_invite', { staff_id: row.id, invite_id: invite.id });
  return row.id;
};

const managedList = ({ p_clinic_id }, ctx) => {
  const role = managedScope(ctx, p_clinic_id);
  return ctx.t._managed.filter((m) => role && m.clinic_id === p_clinic_id && (role === 'owner' || m.staff_role !== 'admin'))
    .sort((a, b) => a.username.localeCompare(b.username))
    .map((m) => ({ id: m.id, user_id: m.user_id, username: m.username, staff_role: m.staff_role, state: m.state, expires_at: m.expires_at, invite_current: m.state === 'invited' && m.expires_at > now() && ctx.t._invites.some((i) => i.id === m.invite_id && i.status === 'pending') }));
};

export const changeManaged = ({ p_staff_id, p_action, p_destination_clinic_id }, ctx) => {
  const unavailable = () => refuse(42501, "refused");
  const row = ctx.t._managed.find((m) => m.id === p_staff_id);
  const role = row && managedScope(ctx, row.clinic_id);
  if (!role || !row.user_id || row.user_id === ctx.me.userId || (row.staff_role === 'admin' && role !== 'owner')) unavailable();
  if (p_action === 'recover') {
    if (row.state !== 'active' || Date.now() - Date.parse(row.recovered_at ?? 0) < 60000) refuse(42501, "refused");
    row.recovered_at = now();
    sendMail(ctx.t, row.work_email, 'recovery', {});
    return row.work_email;
  }
  const membership = ctx.t._members.find((m) => m.user_id === row.user_id && m.clinic_id === row.clinic_id);
  const needMembership = () => membership ?? refuse(42501, "refused");
  if (p_action === 'transfer') {
    if (role !== 'owner' || managedScope(ctx, p_destination_clinic_id) !== 'owner' || p_destination_clinic_id === row.clinic_id) unavailable();
    needMembership().status = 'suspended';
    ctx.t._members.push({ ...membership, id: uuid(), clinic_id: p_destination_clinic_id, role: row.staff_role, status: row.state });
    row.clinic_id = p_destination_clinic_id;
  } else if (p_action === 'suspend' || p_action === 'resume') {
    const next = p_action === 'suspend' ? 'suspended' : 'active';
    if (next !== row.state) needMembership().status = next;
    row.state = next;
  } else if (p_action !== 'revoke_sessions') refuse('22023', "refused");
  return row.state;
};

const managedBranches = (_args, ctx) => ctx.t._members.filter((m) => m.user_id === ctx.me.userId && m.status === 'active' && ['owner', 'admin'].includes(m.role))
  .map((m) => ({ organization_id: ctx.t._orgs[0].id, clinic_id: m.clinic_id, role: m.role, clinic_name: clinicName(ctx.t, m.clinic_id) }))
  .sort((a, b) => a.clinic_name.localeCompare(b.clinic_name));

export const staff = {
  get_my_pending_invites: pendingInvites,
  accept_clinic_invite: acceptInvite,
  invite_clinic_staff: inviteStaff,
  revoke_clinic_invite: revokeInvite,
  aleef_retry_commercial_staff_invite: retryInvite,
  remove_clinic_member: removeMember,
  update_member_role: updateRole,
  get_clinic_memberships: memberships,
  get_clinic_invites: invites,
  aleef_assign_clinic_staff_username: assignUsername,
  aleef_invite_managed_clinic_staff: inviteManaged,
  aleef_list_managed_clinic_staff: managedList,
  aleef_change_managed_staff: changeManaged,
  aleef_list_managed_staff_branches: managedBranches,
};
