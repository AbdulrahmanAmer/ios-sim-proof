// Dummy data for the owner app (aleef-user-app). Invented; no real person or clinic.
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const U = '11111111-1111-4111-8111-111111111111';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const C3 = 'c3333333-3333-4333-8333-333333333333';
const P1 = 'a1111111-1111-4111-8111-111111111111';
const P2 = 'a2222222-2222-4222-8222-222222222222';
const M1 = 'e1111111-1111-4111-8111-111111111111';

export default {
  user: { id: U, aud: 'authenticated', role: 'authenticated', email: 'dummy.owner@example.invalid', email_confirmed_at: ts(-30), phone: '', created_at: ts(-30), app_metadata: { provider: 'email' }, user_metadata: { first_name: 'Dina', last_name: 'Sample' }, identities: [] },
  tables: {
    profiles: [{ id: U, first_name: 'Dina', last_name: 'Sample', full_name: 'Dina Sample', email: 'dummy.owner@example.invalid', phone: '01000000000', phone_e164: '+201000000000', phone_verified_at: ts(-20), referral_code: 'DINA-1234', wallet_balance: 150, referral_input: null, preferences: { email_alerts: true, sms_alerts: false, push_notifications: true }, language: 'en', status: 'active', avatar_url: null, updated_at: ts(-1) }],
    pets: [
      { id: P1, owner_id: U, owner_name: 'Dina Sample', name: 'Mishmish', species: 'cat', breed: 'Persian', gender: 'female', color: 'Orange', age: 3, weight: 4.2, date_of_birth: day(-1100), status: 'active', picture_url: null, qr_code_url: null, last_visit: day(-40), medical_history: null, vaccination_records: null, created_at: ts(-25), updated_at: ts(-5) },
      { id: P2, owner_id: U, owner_name: 'Dina Sample', name: 'Rex', species: 'dog', breed: 'German Shepherd', gender: 'male', color: 'Black and tan', age: 5, weight: 31, date_of_birth: day(-1900), status: 'active', picture_url: null, qr_code_url: null, last_visit: day(-12), medical_history: null, vaccination_records: null, created_at: ts(-24), updated_at: ts(-3) },
    ],
    memberships: [{ id: M1, user_id: U, plan_name: 'Family', status: 'active', price: 1200, start_date: day(-60), expiry_date: day(305), auto_renew: true, created_at: ts(-60) }],
    membership_pets: [{ membership_id: M1, pet_id: P1, created_at: ts(-60) }, { membership_id: M1, pet_id: P2, created_at: ts(-60) }],
    pricing_tiers: [
      { id: 't1', slug: 'solo', name: 'Solo', tagline: 'One pet', description: 'Covers one pet', monthly_price: 120, annual_price: 1200, original_price: 1500, discount_label: '20% off', is_popular: false, max_pets: 1, limits: {}, metadata: {}, sort_order: 1, created_at: ts(-90), updated_at: ts(-90) },
      { id: 't2', slug: 'family', name: 'Family', tagline: 'Up to three pets', description: 'Covers up to three pets', monthly_price: 200, annual_price: 2000, original_price: 2600, discount_label: '25% off', is_popular: true, max_pets: 3, limits: {}, metadata: {}, sort_order: 2, created_at: ts(-90), updated_at: ts(-90) },
    ],
    clinics: [
      { id: C1, name: 'Nile Paws Clinic', status: 'active', type: 'clinic', governorate: 'Cairo', address: '12 Example St, Maadi', phone: '0225550101', email: 'nile@example.invalid', description: 'Dummy clinic for the preview.', services: ['Checkup', 'Vaccination', 'Grooming'], working_days: 'Sat-Thu', working_hours: '10:00-20:00', rating: 4.6, reviews: 38, location_url: null, created_at: ts(-100) },
      { id: C2, name: 'Giza Vet Care', status: 'active', type: 'hospital', governorate: 'Giza', address: '5 Sample Ave, Dokki', phone: '0225550102', email: 'giza@example.invalid', description: 'Another dummy clinic.', services: ['Checkup', 'Surgery', 'Dental'], working_days: 'Daily', working_hours: '09:00-22:00', rating: 4.2, reviews: 17, location_url: null, created_at: ts(-100) },
      { id: C3, name: 'Alex Pet House', status: 'active', type: 'clinic', governorate: 'Alexandria', address: '3 Placeholder Rd', phone: '0335550103', email: 'alex@example.invalid', description: 'Third dummy clinic.', services: ['Checkup', 'Vaccination'], working_days: 'Sat-Thu', working_hours: '11:00-19:00', rating: 4.8, reviews: 52, location_url: null, created_at: ts(-100) },
    ],
    appointments: [
      { id: 'b1', pet_id: P1, clinic_id: C1, user_id: U, appointment_date: day(3), appointment_time: '11:30:00', service_type: 'Checkup', notes: null, status: 'confirmed', responded_at: ts(-1), created_at: ts(-2), updated_at: ts(-1), clinic_name: 'Nile Paws Clinic', pet_name: 'Mishmish', pet_species: 'cat', owner_name: 'Dina Sample' },
      { id: 'b2', pet_id: P2, clinic_id: C2, user_id: U, appointment_date: day(-12), appointment_time: '15:00:00', service_type: 'Vaccination', notes: null, status: 'completed', responded_at: ts(-14), created_at: ts(-15), updated_at: ts(-12), clinic_name: 'Giza Vet Care', pet_name: 'Rex', pet_species: 'dog', owner_name: 'Dina Sample' },
    ],
    vaccine_catalog: [
      { id: 'v1', slug: 'rabies', name_en: 'Rabies', name_ar: 'السعار', description_en: 'Annual rabies vaccine', description_ar: '', default_interval_months: 12, default_post_series_interval_months: 12, dose_2_offset_days: null, requires_clinic: true, schedule_type: 'annual', species: ['cat', 'dog'], is_active: true, sort_order: 1 },
      { id: 'v2', slug: 'fvrcp', name_en: 'FVRCP', name_ar: 'ثلاثي القطط', description_en: 'Feline core vaccine', description_ar: '', default_interval_months: 12, default_post_series_interval_months: 12, dose_2_offset_days: 21, requires_clinic: true, schedule_type: 'series', species: ['cat'], is_active: true, sort_order: 2 },
    ],
    pet_vaccinations: [
      { id: 'pv1', pet_id: P1, vaccine_id: 'v2', status: 'completed', dose_number: 1, administered_at: day(-40), next_due_at: day(325), administered_by_type: 'clinic', administered_by_clinic_id: C1, notes: null, created_at: ts(-40), updated_at: ts(-40) },
      { id: 'pv2', pet_id: P2, vaccine_id: 'v1', status: 'completed', dose_number: 1, administered_at: day(-12), next_due_at: day(353), administered_by_type: 'clinic', administered_by_clinic_id: C2, notes: null, created_at: ts(-12), updated_at: ts(-12) },
    ],
    pet_vaccination_reminder_state: [],
    pet_growth: [{ id: 'g1', pet_id: P1, record_date: day(-30), weight_kg: 4.0, height_cm: 24, created_at: ts(-30) }, { id: 'g2', pet_id: P1, record_date: day(-5), weight_kg: 4.2, height_cm: 24.5, created_at: ts(-5) }],
    pet_medical_history: [{ id: 'm1', pet_id: P2, record_date: day(-12), record_type: 'checkup', diagnosis: 'Healthy', treatment: 'None', notes: 'Annual checkup, dummy record.', created_by: U, created_at: ts(-12), updated_at: ts(-12) }],
    pet_emergency_contacts: [{ id: 'ec1', pet_id: P1, contact_name: 'Sample Relative', phone_number: '01111111111', relation: 'Sister', notes: null, created_at: ts(-20) }],
    notifications: [
      { id: 'n1', profile_id: U, type: 'appointment', title: 'Appointment confirmed', message: 'Nile Paws Clinic confirmed your checkup.', read: false, action_url: '/owner/appointments', data: {}, created_at: ts(-1) },
      { id: 'n2', profile_id: U, type: 'reminder', title: 'Vaccination done', message: 'Rex is up to date on rabies.', read: true, action_url: null, data: {}, created_at: ts(-12) },
    ],
    support_requests: [{ id: 's1', profile_id: U, subject: 'How do I add a second pet?', status: 'resolved', created_at: ts(-10) }],
    support_messages: [],
    clinic_ratings: [{ id: 'r1', clinic_id: C2, user_id: U, appointment_id: 'b2', rating: 5, comment: 'Lovely staff (dummy).', created_at: ts(-11) }],
    account_actions: [],
    push_tokens: [],
    maintenance_settings: [{ id: 'ms1', key: 'app_status', active: true, description: 'dummy', value: { mode: 'live' }, created_at: ts(-90), updated_at: ts(-90) }],
    early_bird_submissions: [],
    pet_qrs: [],
    wallet_transactions: [{ id: 'w1', user_id: U, profile_id: U, amount: 150, type: 'credit', description: 'Referral bonus (dummy)', created_at: ts(-15) }],
  },
  rpc: {
    get_user_appointments: (_a, t) => t.appointments,
    upsert_profile: (a, t) => { const p = t.profiles[0]; for (const [k, v] of Object.entries(a)) if (v !== undefined && v !== null) p[k.replace(/^p_/, '')] = v; return p; },
    generate_qr_token: () => 'DUMMYQRTOKEN0001',
    regenerate_qr_token: () => 'DUMMYQRTOKEN0002',
    book_appointment: () => ({ success: true }),
    cancel_appointment: () => ({ success: true }),
    mark_all_notifications_read: () => null,
    mark_notification_read: () => null,
    delete_notification: () => null,
    delete_all_notifications: () => null,
    save_notification: () => null,
  },
};
