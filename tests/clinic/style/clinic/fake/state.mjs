import { CLINIC, HQ_USER, ORG, SECOND_CLINIC, dayFromNow, inDays, sha256 } from './lib.mjs';
import { DOCUMENT, PROPOSAL_TOKENS, proposalRecord } from './signup.mjs';
import { draftBranch } from './branches.mjs';
import { pictureObjects, pictureState } from './pictures.mjs';

export const SIGNER = { email: 'sami.signer@example.invalid', draft: 'd1000000-0000-4000-8000-000000000001', token: 'b'.repeat(64) };
export const INVITED = { email: 'ines.invited@example.invalid', invite: 'd2000000-0000-4000-8000-000000000001' };
export const PAPER_INTAKE = 'd3000000-0000-4000-8000-000000000001';
export const ADDITIONAL_BRANCH = 'd4000000-0000-4000-8000-000000000003';

const member = (id, userId, clinicId, role, name, email) => ({ id, user_id: userId, clinic_id: clinicId, role, status: 'active', accepted_at: inDays(-30), created_at: inDays(-30), full_name: name, email, phone: null, avatar_url: null, job_title: role });

const signerPacket = () => ({
  id: 'd1000000-0000-4000-8000-0000000000aa', draft_id: SIGNER.draft, channel: 'admin_assisted', owner: HQ_USER, language: 'en',
  annex: { discounts: [{ service_key: 'consultations', service_label: 'Consultations', minimum_pct: 10, included: [], excluded: [] }] },
  details: { registration_clinic_name: 'Mishmish Care Clinic', registration_email: SIGNER.email, clinic_decision_maker_name: 'Sami Signer', clinic_address: '3 Example St, Giza', phone: '', covered_branch_entries: [{ id: 'd1000000-0000-4000-8000-0000000000cc', name: 'Mishmish Care Clinic', address: '3 Example St, Giza' }] },
  review_sha256: sha256(DOCUMENT), completed_at: null, signed_by: null, final_document_path: null,
  link: { token: SIGNER.token, issuance_id: 'd1000000-0000-4000-8000-0000000000bb', expires_at: inDays(7), revoked: false, accepted_at: null, signer_id: null },
});

export function clinicState(original, userId) {
  const base = original.tables;
  const [first] = base.clinics;
  const team = [
    member('cm1', userId, CLINIC, 'owner', 'Dr. Dummy Vet', 'dummy.vet@example.invalid'),
    member('cm1b', userId, SECOND_CLINIC, 'owner', 'Dr. Dummy Vet', 'dummy.vet@example.invalid'),
    member('cm2', 'u2', CLINIC, 'receptionist', 'Nour Receptionist', 'nour@example.invalid'),
    member('cm3', '55555555-5555-4555-8555-555555555555', CLINIC, 'veterinarian', 'Dr. Sample Vet', 'sample.vet@example.invalid'),
    member('cm4', '66666666-6666-4666-8666-666666666666', CLINIC, 'technician', 'Tarek Technician', 'tarek.technician@example.invalid'),
    member('cm5', '77777777-7777-4777-8777-777777777777', CLINIC, 'receptionist', 'Nour Receptionist', 'nour.receptionist@example.invalid'),
    ...[['04', 'Tamer Twoclinics', 'tamer.twoclinics@example.invalid'], ['05', 'Mona Manager', 'mona.manager@example.invalid']].flatMap(([number, name, email]) => [CLINIC, SECOND_CLINIC].map((clinic, index) => member('cm' + number + index, 'bbbbbbbb-0000-4000-8000-0000000000' + number, clinic, 'owner', name, email))),
  ];
  return {
    ...base,
    clinics: [{ ...first, logo_path: null }, { ...first, id: SECOND_CLINIC, name: 'Nile Paws Zamalek', phone: '0225550102', logo_path: null }],
    _followUps: base._followUps.map((row) => ({ ...row, inferred_clinic_id: CLINIC })),
    _members: team,
    _usernames: { u2: 'nour.desk' },
    _people: {},
    _removed: {},
    _selected: {},
    _invites: [{ id: INVITED.invite, email: INVITED.email, clinic_id: CLINIC, membership_role: 'staff', profile_role: 'technician', status: 'pending', invited_by: userId, created_at: inDays(-1), retried_at: null }],
    _managed: [{ id: 'ms1', clinic_id: CLINIC, username: 'nour.desk', work_email: 'nour.desk@example.invalid', staff_role: 'receptionist', state: 'active', user_id: 'u2', expires_at: inDays(30), invite_current: false }],
    _accounts: [], _passwords: {}, _codes: {}, _links: [], _otps: {}, _mail: [], _views: [], _interest: [], _cleared: {}, _questions: [], _onboarding: [], _contracts: [], _records: [{ id: 'mr1', pet_id: base._pets[0].id, clinic_id: CLINIC, record_type: 'checkup', diagnosis: 'Healthy (dummy)', treatment: null, notes: 'Dummy record.', record_date: dayFromNow(-5), created_at: inDays(-5), visit_session_id: null }],
    _attachments: [], _objects: pictureObjects(), _pictures: pictureState(),
    _pets: base._pets.map((pet) => ({ ...pet, image_url: pet.name === 'Luna' ? pictureState()[pet.id].photo : pet.image_url })),
    pet_species: [['cat', 'Cat', 'قطة'], ['dog', 'Dog', 'كلب']].map(([code, name_en, name_ar], at) => ({ code, name_en, name_ar, icon: code, sort_order: at, active: true })),
    pet_breeds: [['cat', 'Persian', 'شيرازي'], ['cat', 'Siamese', 'سيامي'], ['dog', 'German Shepherd', 'جيرمان شيبرد']].map(([species_code, name_en, name_ar], at) => ({ id: at + 1, species_code, name_en, name_ar, sort_order: at, active: true })),
    pet_colors: [['cat', 'Orange', 'برتقالي', '#d2782d'], ['dog', 'Black and tan', 'أسود وبني', '#4a2f1b'], ['cat', 'Cream', 'كريمي', '#eadbb2']].map(([species_code, name_en, name_ar, hex_code], at) => ({ id: at + 1, species_code, name_en, name_ar, hex_code, sort_order: at, active: true })),
    _scanned: base._pets.map((pet) => ({ clinic_id: CLINIC, pet_id: pet.id, archived_at: null })),
    _activity: [
      { id: 'act1', clinic_id: CLINIC, activity_type: 'appointment_confirmed', title: 'Appointment confirmed', description: 'Checkup for Mishmish', created_at: inDays(-0.1) },
      { id: 'act2', clinic_id: CLINIC, activity_type: 'scan', title: 'Pet scanned', description: 'Rex checked in', created_at: inDays(-0.3) },
    ],
    _commitments: [{ clinic_id: CLINIC, service_key: 'consultations', service_label: 'Consultations', minimum_pct: 10, signed_annex_reference: 'DUMMY-ANNEX-1', effective_at: inDays(-60) }],
    _offers: [{ id: 'of1', clinic_id: CLINIC, service_key: 'consultations', offered_pct: 15, starts_at: inDays(-5), ends_at: null, status: 'pending', review_note: null, created_at: inDays(-5) }],
    _orgs: [{ id: ORG, registration_clinic_id: CLINIC, details: { registration_clinic_name: 'Nile Paws Clinic', clinic_decision_maker_name: 'Dr. Dummy Vet' } }],
    _branches: [
      draftBranch('d4000000-0000-4000-8000-000000000001', 'Nile Paws Clinic', 1, { address: '12 Example St, Maadi', latitude: 29.96, longitude: 31.25, clinic_id: CLINIC }),
      draftBranch('d4000000-0000-4000-8000-000000000002', 'Nile Paws Zamalek', 2, { address: '5 Example St, Zamalek', latitude: 30.06, longitude: 31.22, clinic_id: SECOND_CLINIC }),
      draftBranch(ADDITIONAL_BRANCH, 'Nile Paws Heliopolis', 3),
    ],
    _proposals: [
      proposalRecord(PROPOSAL_TOKENS.open),
      proposalRecord('c'.repeat(64), { intake: { scope: { covered_branch_entries: [{ name: 'Main', address: '1 Example St' }] } } }),
      proposalRecord(PROPOSAL_TOKENS.expired, { expires_at: inDays(-1) }),
      proposalRecord(PROPOSAL_TOKENS.revoked, { revoked: true }),
    ],
    _packets: [signerPacket()],
    _paper: [{ intake: PAPER_INTAKE, email: SIGNER.email, clinic: 'Mishmish Paper Clinic', branch: 'Main', address: '7 Example St, Nasr City', decision_maker: 'Sami Signer', acceptance_method: 'paper_signature', registered: false, active: false }],
  };
}
