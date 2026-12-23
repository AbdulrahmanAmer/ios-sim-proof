import { CLINIC, HQ_USER, Refusal, blank, clinicOf, emailShape, hex64, inDays, logActivity, lower, memberOf, needAdmin, now, ok, refuse, sendMail, sha256, uuid } from './lib.mjs';
import { validateOperations } from './operations.mjs';

export const PROPOSAL_TOKENS = { open: 'a'.repeat(64), expired: 'e'.repeat(64), revoked: 'f'.repeat(64) };
export const DOCUMENT = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const MAX_LOGO_BYTES = 2097152;
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const QUESTION_TOPICS = ['offer', 'clinic_details', 'branch_scope', 'service_terms', 'pdf'];

export const proposalRecord = (token, extra = {}) => ({
  id: uuid(), token, status: 'open', version: 1, expires_at: inDays(14), revoked: false, mode: 'clinic', language: 'en', intake: null, draft_id: null,
  rules: [
    { service_key: 'consultations', service_label: 'Consultations', floor: 10 },
    { service_key: 'vaccinations', service_label: 'Vaccinations', floor: 5 },
  ],
  submission: null, branches: [], ...extra,
});

const openProposal = (ctx, token) => ctx.t._proposals.find((p) => p.token === token && !p.revoked && p.expires_at > now());
const myEmail = (ctx) => lower(ctx.me.email);
const needVerified = (ctx, message) => { if (!ctx.me.userId || !ctx.me.verified) refuse(42501, message); };

const readProposal = ({ p_token }, ctx) => {
  const p = openProposal(ctx, p_token);
  if (!p) return null;
  return {
    language: p.language, intake: p.status === 'open' ? p.intake : null, locked: null, mode: p.mode, status: p.status, version: p.version,
    revision_topic: null, fields: [], services: p.rules.filter((r) => r.locked_pct == null).map(({ service_key, service_label, floor }) => ({ service_key, service_label, floor })),
  };
};

const submitProposal = ({ p_token, p_version, p_details, p_discounts }, ctx) => {
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (!/^[0-9a-f]{64}$/.test(p_token ?? '') || !isObject(p_details) || !isObject(p_discounts)) refuse('22023', "refused");
  const p = openProposal(ctx, p_token);
  if (!p || p.status !== 'open' || p.version !== p_version) refuse(42501, "refused");
  const length = (key) => String(p_details[key] ?? '').trim().length;
  const bad = (key, min, max) => length(key) < min || length(key) > max;
  if (bad('clinic_decision_maker_name', 1, 150) || bad('clinic_address', 1, 500) || bad('branch_name', 1, 150) || bad('registration_email', 3, 254) || !emailShape(String(p_details.registration_email).trim()) || length('phone') > 30) refuse('22023', "refused");
  if (Object.keys(p_discounts).some((key) => typeof p_discounts[key] !== 'number' || !p.rules.some((r) => r.service_key === key && r.locked_pct == null))) refuse('22023', "refused");
  if (p.intake) {
    const words = String(p_details.clinic_decision_maker_name).trim().split(/\s+/).length;
    if (words < 2 || bad('signer_position', 1, 100)) refuse('22023', "refused");
    if (p.mode === 'hq' && Object.keys(p_discounts).length) refuse('22023', "refused");
  }
  const picked = p.rules.flatMap((rule) => {
    const value = rule.locked_pct ?? p_discounts[rule.service_key];
    if (p.mode === 'clinic' && value == null) return [];
    if (value == null || value < rule.floor) refuse('23514', "refused");
    return [{ service_key: rule.service_key, service_label: rule.service_label, minimum_pct: value, included: [], excluded: [] }];
  });
  p.submission = { details: p_details, annex: { discounts: picked } };
  p.status = 'submitted';
  return true;
};

const submitProposalBranches = (args, ctx) => {
  const list = args.p_branches;
  if (!/^[0-9a-f]{64}$/.test(args.p_token ?? '') || !Array.isArray(list) || list.length < 1 || list.length > 20) refuse('22023', "refused");
  if (list.some((b) => !b || Object.keys(b).some((k) => !['name', 'address'].includes(k)) || blank(b.name) || blank(b.address) || b.name.length > 150 || b.address.length > 500)) refuse('22023', "refused");
  if (new Set(list.map((b) => lower(b.name) + '|' + lower(b.address))).size !== list.length) refuse('23505', "refused");
  const p = openProposal(ctx, args.p_token);
  if (!p || p.status !== 'open' || p.version !== args.p_version || !p.intake) refuse(42501, "refused");
  submitProposal(args, ctx);
  p.branches = list.map((b) => ({ name: b.name.trim(), address: b.address.trim() }));
  return true;
};

export const approveProposal = (t, token) => {
  const p = t._proposals.find((row) => row.token === token);
  if (p?.status !== 'submitted') refuse('55000', "refused");
  const { details, annex } = p.submission;
  p.status = 'approved';
  p.draft_id = uuid();
  const packet = {
    id: uuid(), draft_id: p.draft_id, channel: 'admin_assisted', owner: HQ_USER, language: p.language, annex,
    details: { registration_clinic_name: details.branch_name, registration_email: lower(details.registration_email), clinic_decision_maker_name: details.clinic_decision_maker_name, clinic_address: details.clinic_address, phone: details.phone, covered_branch_entries: [{ id: uuid(), name: details.branch_name, address: details.clinic_address }, ...p.branches.map((branch) => ({ id: uuid(), ...branch }))] },
    review_sha256: sha256(DOCUMENT), completed_at: null, signed_by: null, final_document_path: null,
    link: { token: hex64(), issuance_id: uuid(), expires_at: inDays(7), revoked: false, accepted_at: null, signer_id: null },
  };
  t._packets.push(packet);
  sendMail(t, packet.details.registration_email, 'signing_link', { draft_id: packet.draft_id, token: packet.link.token });
  return { draft_id: packet.draft_id, token: packet.link.token };
};

const assisted = (ctx, draftId) => ctx.t._packets.find((p) => p.draft_id === draftId && p.channel === 'admin_assisted');
const signingUnavailable = () => refuse(42501, "refused");

const openSigningLink = ({ p_draft_id, p_token, p_review_hash }, ctx) => {
  const packet = assisted(ctx, p_draft_id);
  if (!ctx.me.userId || !packet?.review_sha256 || packet.owner === ctx.me.userId) signingUnavailable();
  const { link } = packet;
  if (!ctx.me.verified || myEmail(ctx) !== lower(packet.details.registration_email)) signingUnavailable();
  if (link.revoked || (p_token && p_token !== link.token) || (!packet.completed_at && link.expires_at <= now()) || (link.signer_id && link.signer_id !== ctx.me.userId)) signingUnavailable();
  if (p_review_hash) {
    if (p_review_hash !== packet.review_sha256) refuse('23514', "refused");
    if (!link.accepted_at && !packet.completed_at) Object.assign(link, { signer_id: ctx.me.userId, accepted_at: now() });
  }
  return { packet_id: packet.id, language: packet.language, review_sha256: packet.review_sha256, signer_session_id: ctx.me.userId, completed_at: packet.completed_at, accepted_at: link.accepted_at, issuance_id: link.issuance_id };
};

const registrationAllowed = (ctx, packet) => Boolean(packet?.completed_at && packet.signed_by === ctx.me.userId && packet.channel === 'admin_assisted');

const context = ({ p_draft_id, p_token, p_invited }, ctx) => {
  const unavailable = () => refuse(42501, "refused");
  if (!ctx.me.userId || (p_invited !== true && !p_token)) unavailable();
  const packet = assisted(ctx, p_draft_id) ?? unavailable();
  if (!packet.completed_at) openSigningLink({ p_draft_id, p_token }, ctx);
  else if (!registrationAllowed(ctx, packet)) unavailable();
  const d = packet.details;
  return {
    recipient_id: ctx.me.userId, clinic_name: d.registration_clinic_name, clinic_address: d.clinic_address ?? null, signer_name: d.clinic_decision_maker_name, account_email: d.registration_email,
    branch_addendum: 'addendum_organization_id' in d, phone: d.phone ?? null, branches: d.covered_branch_entries ?? [], covered_branches: d.covered_branches ?? null, excluded_branches: d.excluded_branches ?? null,
    terms: (packet.annex.discounts ?? []).map((row) => ({ service: row.service_key, minimum_pct: row.minimum_pct })), branch_terms: [],
  };
};

const branding = (args, ctx) => {
  const { p_action: action, p_mime: mime, p_path: path } = args;
  const unavailable = () => refuse(42501, "refused");
  if (!ctx.me.userId || !['read', 'prepare', 'finalize', 'remove'].includes(action)) unavailable();
  context(args, ctx);
  const packet = assisted(ctx, args.p_draft_id);
  const logo = packet.branding ??= { recipient: ctx.me.userId, current: null, pending: null };
  if (logo.recipient !== ctx.me.userId) unavailable();
  if (action === 'read') return { path: logo.current };
  if (action === 'remove') { Object.assign(logo, { current: null, pending: null }); return { path: null }; }
  if (action === 'prepare') {
    const extension = LOGO_TYPES[mime] ?? refuse('22023', "refused");
    logo.pending = { path: `${ctx.me.userId}/${packet.id}/${uuid()}.${extension}`, mime, until: inDays(10 / 1440) };
    return { path: logo.pending.path };
  }
  const object = ctx.t._objects.find((o) => o.bucket === 'clinic-onboarding-branding' && o.name === path);
  if (!path || path !== logo.pending?.path || logo.pending.until <= now() || object?.mime !== logo.pending.mime || object.size < 1 || object.size > MAX_LOGO_BYTES) refuse('22023', "refused");
  Object.assign(logo, { current: path, pending: null });
  return { path };
};

const draftRow = (ctx, draftId) => ctx.t._packets.find((p) => p.draft_id === draftId);
const needDraftAccess = (ctx) => { if (!ctx.me.userId) refuse(42501, "refused"); };

const getDraft = ({ p_draft_id }, ctx) => {
  needDraftAccess(ctx);
  const p = draftRow(ctx, p_draft_id);
  if (!p || p.owner !== ctx.me.userId || p.completed_at || p.channel !== 'clinic_self_service') return [];
  return [{ packet_id: p.id, language: p.language, revision: '1', intake_channel: p.channel, clinic_details: p.details, annex_a: p.annex, under_review: Boolean(p.review_sha256) }];
};

export const saveDraft = ({ p_draft_id, p_language, p_channel, p_clinic_details, p_annex_a }, ctx) => {
  needDraftAccess(ctx);
  if (!ctx.me.verified) refuse(42501, "refused");
  if (p_channel === 'admin_assisted') refuse(42501, "refused");
  if (p_channel !== 'clinic_self_service') refuse('22023', "refused");
  if (lower(p_clinic_details?.registration_email) !== myEmail(ctx)) refuse('23514', "refused");
  if (!p_draft_id || !['ar', 'en'].includes(p_language) || !p_annex_a || blank(p_clinic_details.registration_clinic_name)) refuse('22023', "refused");
  const existing = draftRow(ctx, p_draft_id);
  if (existing) {
    if (existing.owner !== ctx.me.userId || existing.language !== p_language || existing.review_sha256 || existing.completed_at) refuse(42501, "refused");
    Object.assign(existing, { details: p_clinic_details, annex: p_annex_a });
    return existing.id;
  }
  const packet = { id: uuid(), draft_id: p_draft_id, channel: p_channel, owner: ctx.me.userId, language: p_language, details: p_clinic_details, annex: p_annex_a, review_sha256: null, completed_at: null, signed_by: null, final_document_path: null };
  ctx.t._packets.push(packet);
  return packet.id;
};

const signingDraft = ({ p_draft_id }, ctx) => {
  if (!ctx.me.userId) refuse(42501, "refused");
  const p = draftRow(ctx, p_draft_id);
  const mine = p && ((p.channel === 'clinic_self_service' && p.owner === ctx.me.userId) || (p.channel === 'admin_assisted' && p.completed_at));
  if (!mine || !p.review_sha256 || !ctx.me.verified || myEmail(ctx) !== lower(p.details.registration_email)) return [];
  return [{ packet_id: p.id, language: p.language, revision: '1', clinic_details: p.details, annex_a: p.annex, review_sha256: p.review_sha256, render_source_sha256: sha256('template-' + p.language), signer_session_id: ctx.me.userId, completed_at: p.completed_at }];
};

const complete = (ctx, packet) => {
  if (packet.completed_at) return;
  Object.assign(packet, { completed_at: now(), signed_by: ctx.me.userId, final_document_path: `packets/${packet.id}.pdf` });
  ctx.t._objects.push({ bucket: 'clinic-contracts', name: packet.final_document_path, mime: 'application/pdf', size: DOCUMENT.length });
};

export const agreementReview = (body, ctx) => {
  const invalid = (status, error) => ({ status, json: { error } });
  const action = body.action ?? 'open_own_review';
  const packet = draftRow(ctx, body.draft_id);
  const pdf = () => ({ status: 200, pdf: DOCUMENT, headers: { 'x-review-sha256': packet.review_sha256, 'access-control-expose-headers': 'x-review-sha256,content-type' } });
  if (!ctx.me.userId) return invalid(401, 'unauthorized');
  if (!packet) return invalid(400, 'invalid_draft');
  const invited = packet.channel === 'admin_assisted';
  try {
    if (invited && action !== 'download_signed') {
      openSigningLink({ p_draft_id: body.draft_id, p_token: body.link_token || null }, ctx);
    } else if (!invited && action !== 'download_signed' && packet.owner !== ctx.me.userId) return invalid(403, 'signing_draft_unavailable');
    if (action === 'open_own_review') {
      packet.review_sha256 ??= sha256(DOCUMENT);
      return pdf();
    }
    if (action.startsWith('open_')) return packet.completed_at ? { status: 200, json: { ok: true, packet_id: packet.id } } : pdf();
    if (action === 'download_signed') return packet.completed_at && packet.signed_by === ctx.me.userId ? pdf() : invalid(403, 'signing_draft_unavailable');
    if (action.startsWith('accept_')) {
      if (body.accepted !== true) return invalid(400, 'consent_required');
      if (body.review_sha256 !== packet.review_sha256) return invalid(409, 'review_changed');
      if (invited) openSigningLink({ p_draft_id: body.draft_id, p_token: body.link_token || null, p_review_hash: body.review_sha256 }, ctx);
      complete(ctx, packet);
      return { status: 200, json: { ok: true, packet_id: packet.id } };
    }
    return invalid(400, 'invalid_action');
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return invalid(403, error.code);
  }
};

const requestCorrection = ({ p_draft_id, p_token, p_review_sha256, p_correction }, ctx) => {
  const length = String(p_correction ?? '').trim().length;
  if (length < 4 || length > 1000 || !/^[a-f0-9]{64}$/.test(p_review_sha256 ?? '')) refuse('22023', "refused");
  const permit = openSigningLink({ p_draft_id, p_token: p_token || null }, ctx);
  if (permit.review_sha256 !== p_review_sha256 || permit.completed_at || permit.accepted_at) refuse('55000', "refused");
  assisted(ctx, p_draft_id).link.revoked = true;
  return null;
};

const askQuestion = ({ p_draft_id, p_token, p_review_sha256, p_topic, p_note }, ctx) => {
  if (!QUESTION_TOPICS.includes(p_topic) || String(p_note ?? '').trim().length > 1000) refuse('22023', "refused");
  const permit = openSigningLink({ p_draft_id, p_token: p_token || null }, ctx);
  if (permit.review_sha256 !== p_review_sha256 || permit.completed_at || permit.accepted_at) refuse(42501, "refused");
  const open = ctx.t._questions.some((q) => q.draft_id === p_draft_id && q.recipient === ctx.me.userId && q.topic === p_topic && !q.resolved_at);
  if (!open) ctx.t._questions.unshift({ id: uuid(), draft_id: p_draft_id, recipient: ctx.me.userId, topic: p_topic, note: String(p_note ?? '').trim(), created_at: now(), resolved_at: null, response: null, responded_at: null });
  return { success: true, already_open: open };
};

const questionHistory = ({ p_draft_id }, ctx) => ctx.t._questions.filter((q) => q.draft_id === p_draft_id && q.recipient === ctx.me.userId).map(({ draft_id, recipient, ...row }) => row);

const signedPacket = ({ p_draft_id }, ctx) => {
  const p = draftRow(ctx, p_draft_id);
  if (!p?.completed_at || p.signed_by !== ctx.me.userId) refuse(42501, "refused");
  return {
    packet_id: p.id, path: p.final_document_path, sha256: sha256(DOCUMENT), signed_at: p.completed_at, clinic_name: p.details.registration_clinic_name, clinic_address: p.details.clinic_address ?? null,
    signer_name: p.details.clinic_decision_maker_name ?? ctx.me.name, can_register: p.channel === 'admin_assisted', registered: ctx.t._onboarding.some((r) => r.packet_id === p.id),
  };
};

export const phoneTaken = (t, phone) => Boolean(phone) && t.clinics.some((c) => c.phone === phone);
export const uniquePhone = () => refuse('23505', "refused");
export const sameText = (value) => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const clinicMayExist = (t, name, address) => t.clinics.some((c) => sameText(c.name) === sameText(name) || (sameText(address).length >= 12 && sameText(c.address) === sameText(address)));

const autoApproval = (t) => t.maintenance_settings.find((row) => row.key === 'clinic_auto_approval' && row.active)?.value?.enabled ?? true;

const createClinic = (ctx, packet, fields, approved) => {
  if (phoneTaken(ctx.t, fields.phone)) uniquePhone();
  const clinic = { ...clinicOf(ctx.t, CLINIC), id: uuid(), type: 'general', description: null, location_url: null, governorate: null, working_days: null, working_hours: null, services: null, ...fields, email: lower(ctx.me.email), status: approved ? 'active' : 'pending', logo_path: null, rating: null, reviews: 0 };
  ctx.t.clinics.push(clinic);
  ctx.t._members.push({ id: uuid(), user_id: ctx.me.userId, clinic_id: clinic.id, role: 'owner', status: approved ? 'active' : 'invited', accepted_at: approved ? now() : null, created_at: now(), full_name: fields.full_name, email: clinic.email, phone: clinic.phone, avatar_url: null, job_title: 'Owner' });
  const request = { id: uuid(), packet_id: packet.id, user_id: ctx.me.userId, status: approved ? 'approved' : 'pending', clinic_id: clinic.id, phone: clinic.phone, name: clinic.name, payload: fields, created_at: now() };
  ctx.t._onboarding.push(request);
  ctx.t._contracts.push({ packet_id: packet.id, clinic_id: clinic.id, document_path: packet.final_document_path });
  if (approved) delete ctx.t._people[ctx.me.userId];
  else ctx.t._people[ctx.me.userId] = { membership_status: 'invited', clinic_name: clinic.name, clinic_id: clinic.id };
  return request;
};

const signedRegistration = (args, ctx) => {
  const denied = () => refuse(42501, "refused");
  if (!ctx.me.userId) denied();
  const packet = ctx.t._packets.find((p) => p.id === args.p_packet_id);
  if (!packet || !((packet.owner === ctx.me.userId && packet.channel === 'clinic_self_service') || registrationAllowed(ctx, packet))) denied();
  const assistedIntake = packet.channel === 'admin_assisted';
  if (assistedIntake && 'addendum_organization_id' in packet.details) refuse('23514', "refused");
  if (!packet.completed_at) refuse('23514', "refused");
  const existing = ctx.t._onboarding.find((r) => r.packet_id === packet.id);
  if (existing) {
    if (existing.user_id !== ctx.me.userId) denied();
    return { success: true, request_id: existing.id, clinic_id: existing.clinic_id, auto_approved: existing.status === 'approved' };
  }
  let payload = args.p_clinic_payload;
  if (!ctx.me.verified || myEmail(ctx) !== lower(packet.details.registration_email) || !lower(payload?.name) || lower(payload.name) !== lower(packet.details.registration_clinic_name)) refuse('23514', "refused");
  let fullName = args.p_full_name;
  if (assistedIntake) {
    if (ctx.t._contracts.some((c) => c.packet_id === packet.id)) refuse('23505', "refused");
    payload = { type: 'veterinary', name: packet.details.registration_clinic_name, address: packet.details.clinic_address, services: (packet.annex.discounts ?? []).map((row) => row.service_key) };
    fullName = packet.details.clinic_decision_maker_name;
    if (String(args.p_phone ?? '').length > 30) refuse('22023', "refused");
    if (clinicMayExist(ctx.t, payload.name, payload.address)) refuse('23505', "refused");
  }
  const approved = !assistedIntake && autoApproval(ctx.t);
  const text = (value) => String(value ?? '').trim();
  const phone = text(args.p_phone) || text(payload.phone) || null;
  const chosen = Object.fromEntries(['type', 'address', 'description', 'location_url', 'working_days', 'working_hours', 'governorate', 'services'].map((key) => [key, payload[key] || null]));
  const request = createClinic(ctx, packet, { ...chosen, type: payload.type || 'general', name: text(payload.name), phone, full_name: text(fullName) || text(args.p_first_name + ' ' + (args.p_last_name ?? '')) || ctx.me.email.split('@')[0] }, approved);
  return { success: true, request_id: request.id, clinic_id: request.clinic_id, auto_approved: approved };
};

const submitOnboarding = ({ p_draft_id, p_operations }, ctx) => {
  const packet = assisted(ctx, p_draft_id);
  if (!registrationAllowed(ctx, packet)) refuse(42501, "refused");
  const register = (phone) => signedRegistration({ p_packet_id: packet.id, p_phone: phone, p_full_name: packet.details.clinic_decision_maker_name, p_clinic_payload: { name: packet.details.registration_clinic_name } }, ctx);
  if (ctx.t._onboarding.some((r) => r.packet_id === packet.id)) return register(null);
  const operations = validateOperations(ctx.t, packet, ctx.me.userId, p_operations);
  const result = register(operations.phone.trim() || null);
  const request = ctx.t._onboarding.find((r) => r.id === result.request_id);
  Object.assign(request.payload, { commercial_operations: operations, commercial_operational_version: 2 });
  return result;
};

export const decideRegistration = (t, requestId, approve) => {
  const request = t._onboarding.find((r) => r.id === requestId);
  if (request?.status !== 'pending') refuse('55000', "refused");
  request.status = approve ? 'approved' : 'rejected';
  const member = t._members.find((m) => m.user_id === request.user_id && m.clinic_id === request.clinic_id);
  if (!approve) {
    t._people[request.user_id] = { membership_status: 'rejected', clinic_name: request.name, clinic_id: request.clinic_id };
    return { status: 'rejected' };
  }
  clinicOf(t, request.clinic_id).status = 'active';
  Object.assign(member, { status: 'active', accepted_at: now() });
  delete t._people[request.user_id];
  return { status: 'approved', clinic_id: request.clinic_id };
};

const completion = ({ p_draft_id }, ctx) => {
  const packet = assisted(ctx, p_draft_id);
  if (!registrationAllowed(ctx, packet)) refuse(42501, "refused");
  const request = ctx.t._onboarding.find((r) => r.packet_id === packet.id && r.user_id === ctx.me.userId);
  if (!request) return { request_status: null, profile_ready: false };
  return { request_status: request.status, profile_ready: request.status === 'approved' && clinicOf(ctx.t, request.clinic_id)?.status === 'active' && memberOf(ctx.t, ctx.me.userId, request.clinic_id)?.role === 'owner' };
};

const logoWriter = (ctx, message) => (ctx.me.active && ctx.me.role === 'owner' ? ctx.me.clinicId : refuse(42501, message));

const updateLogo = ({ p_logo_path }, ctx) => {
  if (!ctx.me.userId || !ctx.me.active) refuse(42501, "refused");
  const clinicId = logoWriter(ctx, "refused");
  if (p_logo_path != null) {
    if (!new RegExp(`^${clinicId}/[a-z0-9][a-z0-9._-]{0,99}\\.(jpg|jpeg|png|webp)$`, 'i').test(p_logo_path) || p_logo_path.includes('..')) refuse('22023', "refused");
    if (!ctx.t._objects.some((o) => o.bucket === 'clinic-logos' && o.name === p_logo_path)) refuse('22023', "not_found");
  }
  clinicOf(ctx.t, clinicId).logo_path = p_logo_path ?? null;
  logActivity(ctx, clinicId, 'profile_update', 'Clinic Logo Updated', 'Clinic logo was updated');
  return { success: true, logo_path: p_logo_path ?? null };
};

const clearLogo = ({ p_expected_path }, ctx) => {
  const clinicId = logoWriter(ctx, "refused");
  if (!p_expected_path?.startsWith(clinicId + '/')) refuse(42501, "refused");
  const clinic = clinicOf(ctx.t, clinicId);
  if (clinic.logo_path !== p_expected_path) refuse('40001', "refused");
  clinic.logo_path = null;
  return { success: true };
};

const stagedBranding = ({ p_clinic_id }, ctx) => {
  const request = ctx.t._onboarding.find((r) => r.clinic_id === p_clinic_id && r.status === 'approved' && r.user_id === ctx.me.userId);
  const logo = request && ctx.t._packets.find((p) => p.id === request.packet_id)?.branding;
  return logo?.current ? { path: logo.current, auto_publish: true } : null;
};

const paper = (ctx, intake) => {
  const row = ctx.t._paper.find((p) => p.intake === intake && lower(p.email) === myEmail(ctx));
  return row ?? refuse(42501, "refused");
};
const paperView = (row) => ({ clinic: row.clinic, branch: row.branch, address: row.address, decision_maker: row.decision_maker, acceptance_method: row.acceptance_method, registered: row.registered, active: row.active });
const submitPaper = ({ p_intake, p_phone, p_governorate }, ctx) => {
  const row = paper(ctx, p_intake);
  if (row.registered) return paperView(row);
  const length = String(p_governorate ?? '').trim().length;
  if (!/^\+?[0-9][0-9 ()-]{6,23}$/.test(p_phone ?? '') || length < 1 || length > 100) refuse('22023', "refused");
  if (clinicMayExist(ctx.t, row.clinic, row.address)) refuse('23505', "refused");
  if (phoneTaken(ctx.t, p_phone)) uniquePhone();
  Object.assign(row, { registered: true, phone: p_phone, governorate: p_governorate });
  return paperView(row);
};

export const listContracts = ({ p_clinic_id }, ctx) => {
  needAdmin(ctx, p_clinic_id, "refused");
  return ctx.t._contracts.filter((c) => c.clinic_id === p_clinic_id).map((c) => {
    const packet = ctx.t._packets.find((p) => p.id === c.packet_id);
    return { packet_id: c.packet_id, language: packet?.language ?? 'en', revision: '1', completed_at: packet?.completed_at ?? null, document_path: c.document_path, document_sha256: sha256(DOCUMENT) };
  });
};

export const signup = {
  aleef_read_clinic_proposal_invitation: readProposal,
  aleef_submit_clinic_commercial_proposal: submitProposal,
  aleef_submit_clinic_proposal_branches: submitProposalBranches,
  aleef_clinic_commercial_question_history: questionHistory,
  aleef_open_clinic_signing_link: openSigningLink,
  aleef_commercial_onboarding_context: context,
  aleef_commercial_branding: branding,
  aleef_get_clinic_agreement_draft: getDraft,
  aleef_save_clinic_agreement_draft: saveDraft,
  aleef_get_clinic_agreement_signing_draft: signingDraft,
  aleef_request_commercial_agreement_correction: requestCorrection,
  aleef_submit_commercial_recipient_question: askQuestion,
  aleef_submit_commercial_onboarding: submitOnboarding,
  aleef_get_commercial_onboarding_completion: completion,
  aleef_clinic_signed_packet: signedPacket,
  aleef_submit_signed_clinic_registration: signedRegistration,
  update_clinic_logo: updateLogo,
  aleef_clear_clinic_profile_logo: clearLogo,
  aleef_active_clinic_staged_branding: stagedBranding,
  aleef_paper_owner_registration: ({ p_intake }, ctx) => paperView(paper(ctx, p_intake)),
  aleef_submit_paper_owner_registration: submitPaper,
  aleef_list_clinic_contracts: listContracts,
};
