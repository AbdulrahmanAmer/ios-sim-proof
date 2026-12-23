// Dummy data for the clinic app (aleef-clinic). Invented; no real person or clinic.
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const U = '22222222-2222-4222-8222-222222222222';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const ok = (data) => ({ success: true, data });

const pets = [
  { id: 'a1111111-1111-4111-8111-111111111111', scanned_pet_id: 'sp1', owner_id: 'o1', name: 'Mishmish', species: 'cat', breed: 'Persian', age: 3, date_of_birth: day(-1100), weight: 4.2, color: 'Orange', gender: 'female', image_url: null, medical_history: null, vaccination_records: null, status: 'active', checked_out: false, notes: null, visit_reason: 'Checkup', owner_name: 'Dina Sample', owner_email: 'dina@example.invalid', owner_phone: '01000000000', first_scan_at: ts(-40), last_scan_at: ts(-2), total_visits: 3, created_at: ts(-40), updated_at: ts(-2), archived_at: null, subscription_active: true },
  { id: 'a2222222-2222-4222-8222-222222222222', scanned_pet_id: 'sp2', owner_id: 'o2', name: 'Rex', species: 'dog', breed: 'German Shepherd', age: 5, date_of_birth: day(-1900), weight: 31, color: 'Black and tan', gender: 'male', image_url: null, medical_history: null, vaccination_records: null, status: 'active', checked_out: false, notes: null, visit_reason: 'Vaccination', owner_name: 'Karim Example', owner_email: 'karim@example.invalid', owner_phone: '01222222222', first_scan_at: ts(-30), last_scan_at: ts(-1), total_visits: 2, created_at: ts(-30), updated_at: ts(-1), archived_at: null, subscription_active: true },
  { id: 'a3333333-3333-4333-8333-333333333333', scanned_pet_id: 'sp3', owner_id: 'o3', name: 'Luna', species: 'cat', breed: 'Siamese', age: 2, date_of_birth: day(-800), weight: 3.6, color: 'Cream', gender: 'female', image_url: null, medical_history: null, vaccination_records: null, status: 'active', checked_out: true, notes: null, visit_reason: 'Dental', owner_name: 'Sara Placeholder', owner_email: 'sara@example.invalid', owner_phone: '01555555555', first_scan_at: ts(-10), last_scan_at: ts(-10), total_visits: 1, created_at: ts(-10), updated_at: ts(-10), archived_at: null, subscription_active: false },
];
const mkAppt = (id, pet, d, time, service, status) => ({ id, patient_id: pet.id, staff_id: null, appointment_date: day(d), appointment_time: time, service_type: service, status, notes: null, created_at: ts(-3), updated_at: ts(-1), inferred_clinic_id: C1, pet: { id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, owner_name: pet.owner_name, owner_phone: pet.owner_phone } });
const appts = [mkAppt('ap1', pets[0], 0, '10:30:00', 'Checkup', 'confirmed'), mkAppt('ap2', pets[1], 0, '12:00:00', 'Vaccination', 'confirmed'), mkAppt('ap3', pets[2], 2, '16:00:00', 'Dental', 'confirmed'), mkAppt('ap4', pets[0], -5, '11:00:00', 'Checkup', 'completed')];
const requests = [
  { id: 'rq1', clinic_id: C1, pet_id: pets[1].id, pet_name: 'Rex', pet_species: 'dog', pet_breed: 'German Shepherd', owner_id: 'o2', owner_name: 'Karim Example', owner_phone: '01222222222', owner_email: 'karim@example.invalid', service_type: 'Checkup', preferred_date: day(4), preferred_time_slot: '11:00:00', notes: 'Limping a little (dummy).', status: 'pending', rejection_reason: null, approved_date: null, approved_time: null, assigned_staff_id: null, proposed_date: null, proposed_time: null, proposed_at: null, proposed_by: null, created_at: ts(-1), updated_at: ts(-1), responded_at: null, subscription_active: true },
];
const followUps = [
  { id: 'fu1', pet_id: pets[0].id, pet_name: 'Mishmish', pet_species: 'cat', pet_breed: 'Persian', owner_name: 'Dina Sample', owner_id: 'o1', owner_phone: '01000000000', appointment_date: day(7), appointment_time: '10:00:00', service_type: 'Follow-up', notes: null, status: 'confirmed', owner_confirmation_status: 'pending', owner_confirmation_at: null, owner_decline_reason: null, original_appointment_id: 'ap4', original_appointment_date: day(-5), original_appointment_time: '11:00:00', original_service_type: 'Checkup', cancelled_at: null, cancelled_by: null, cancellation_reason: null, cancellation_source: null, archived_at: null, followup_nudge_last_sent_at: null },
];

export default {
  user: { id: U, aud: 'authenticated', role: 'authenticated', email: 'dummy.vet@example.invalid', email_confirmed_at: ts(-60), phone: '', created_at: ts(-60), app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Dr. Dummy Vet' }, identities: [] },
  tables: {
    notifications: [{ id: 'n1', profile_id: U, type: 'appointment_request', title: 'New appointment request', message: "refused", read: false, action_url: '/app/appointments', data: {}, created_at: ts(-1) }],
    maintenance_settings: [{ id: 'ms1', key: 'app_status', active: true, description: 'dummy', value: { mode: 'live' }, created_at: ts(-90), updated_at: ts(-90) }],
    clinics: [{ id: C1, name: 'Nile Paws Clinic', status: 'active', type: 'clinic', governorate: 'Cairo', address: '12 Example St, Maadi', phone: '0225550101', email: 'nile@example.invalid', description: "refused", services: ['Checkup', 'Vaccination', 'Grooming', 'Dental'], working_days: 'Sat-Thu', working_hours: '10:00-20:00', rating: 4.6, reviews: 38 }],
    profiles: [{ id: U, email: 'dummy.vet@example.invalid', full_name: 'Dr. Dummy Vet' }],
    pet_vaccinations: [{ id: 'pv1', pet_id: pets[0].id, vaccine_id: 'v2', status: 'completed', dose_number: 1, administered_at: day(-40), next_due_at: day(325), administered_by_type: 'clinic', administered_by_clinic_id: C1, created_at: ts(-40), updated_at: ts(-40) }],
    vaccine_catalog: [
      { id: 'v1', slug: 'rabies', name_en: 'Rabies', name_ar: 'السعار', default_interval_months: 12, species: ['cat', 'dog'], is_active: true, sort_order: 1, schedule_type: 'annual', requires_clinic: true },
      { id: 'v2', slug: 'fvrcp', name_en: 'FVRCP', name_ar: 'ثلاثي القطط', default_interval_months: 12, species: ['cat'], is_active: true, sort_order: 2, schedule_type: 'series', requires_clinic: true },
    ],
    pet_vaccination_audit: [],
    pet_clinic_sessions: [],
    clinic_support_requests: [{ id: 'cs1', clinic_id: C1, subject: 'Question about staff roles', status: 'open', created_at: ts(-2) }],
    clinic_support_messages: [],
    push_tokens: [],
    appointments: [],
    // lists served by the rpcs below; kept in tables so the dev toolbar can add rows and reset restores them
    _pets: pets, _appts: appts, _requests: requests, _followUps: followUps,
  },
  rpcDefault: { success: true, data: [] },
  rpc: {
    get_my_profile: () => ({ id: U, email: 'dummy.vet@example.invalid', full_name: 'Dr. Dummy Vet', first_name: 'Dummy', last_name: 'Vet', avatar_url: null, role: 'owner', clinic_id: C1, phone: '01012345678', job_title: 'Veterinarian', preferences: {}, language: 'en', membership_status: 'active', clinic_name: 'Nile Paws Clinic' }),
    get_clinic_dashboard_stats: () => ({ success: true, total_pets: 3, appointments_today: 2, active_staff: 2, weekly_scans: 5, pending_requests: 1, checked_in_today: 1, checked_out_today: 1, pending_follow_ups: 1, overdue_follow_ups: 0, appointments_this_week: 4, new_pets_this_week: 1, top_service: 'Checkup', unattended_count: 0 }),
    get_clinic_pets: (_a, t) => ok(t._pets),
    get_clinic_appointments: (_a, t) => ok(t._appts),
    get_appointment_requests: (_a, t) => ok(t._requests),
    get_clinic_follow_ups: (_a, t) => ok(t._followUps),
    get_clinic_profile: (_a, t) => ok(t.clinics[0]),
    get_clinic_activity: () => ok([
      { id: 'act1', activity_type: 'appointment', title: 'Appointment confirmed', description: 'Checkup for Mishmish', created_at: ts(-0.1) },
      { id: 'act2', activity_type: 'scan', title: 'Pet scanned', description: 'Rex checked in', created_at: ts(-0.3) },
    ]),
    get_clinic_memberships: () => ok([
      { id: 'cm1', user_id: U, clinic_id: C1, role: 'clinic_admin', status: 'active', accepted_at: ts(-60), created_at: ts(-60), full_name: 'Dr. Dummy Vet', email: 'dummy.vet@example.invalid', phone: '01012345678', avatar_url: null, job_title: 'Veterinarian' },
      { id: 'cm2', user_id: 'u2', clinic_id: C1, role: 'clinic_staff', status: 'active', accepted_at: ts(-30), created_at: ts(-30), full_name: 'Nour Receptionist', email: 'nour@example.invalid', phone: null, avatar_url: null, job_title: 'Receptionist' },
    ]),
    get_clinic_ratings_summary: () => ok({ average: 4.6, total: 38, distribution: { 5: 28, 4: 7, 3: 2, 2: 1, 1: 0 }, recent: [{ id: 'rv1', rating: 5, review_text: 'Great care (dummy).', created_at: ts(-3), owner_name: 'Dina Sample' }] }),
    get_clinic_scan_history: () => ok([]),
    list_unattended_appointments: () => [],
    get_clinic_invites: () => [],
    get_clinic_vaccination_reminders_summary: () => ({ success: true, overdue: 1, due_this_week: 2, upcoming_30d: 4, list: [] }),
    update_my_profile: () => ({ success: true }),
    get_sla_pipeline_health: () => ({ success: true }),
    get_workflow_health: () => ({ success: true }),
    check_idempotency: () => ({ exists: false }),
    store_idempotency: () => null,
    verify_diagnostics_access: () => ({ success: true, allowed: true }),
  },
};
