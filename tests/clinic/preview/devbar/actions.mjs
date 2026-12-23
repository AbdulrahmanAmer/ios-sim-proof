// Quick actions of the dev toolbar: they edit the fake's in-memory dummy data directly.
// Each: { id, label, run(tables, user) -> message }. Loaded by fake-supabase.mjs.
const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const rid = () => 'dev-' + Math.random().toString(16).slice(2, 10);
const NAMES = ['Biscuit', 'Cleo', 'Simba', 'Coco', 'Bella', 'Zeus', 'Nala', 'Oreo'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const list = (t, k) => (t[k] ||= []);

export const actions = {
  owner: [
    { id: 'add-pet', label: 'Add a pet', run(t, u) {
      const name = pick(NAMES); const dog = Math.random() < 0.5;
      list(t, 'pets').push({ id: rid(), owner_id: u.id, owner_name: 'Dummy Owner', name, species: dog ? 'dog' : 'cat', breed: dog ? 'Beagle' : 'Siamese', gender: 'female', color: 'Brown', age: 2, weight: 5, date_of_birth: day(-700), status: 'active', picture_url: null, qr_code_url: null, last_visit: null, medical_history: null, vaccination_records: null, created_at: ts(0), updated_at: ts(0) });
      return `Added pet ${name}`;
    } },
    { id: 'book-appointment', label: 'Book an appointment', run(t, u) {
      const pet = list(t, 'pets').find((p) => p.owner_id === u.id); const clinic = list(t, 'clinics')[0];
      if (!pet) return 'This user has no pet: add a pet first';
      list(t, 'appointments').push({ id: rid(), pet_id: pet.id, clinic_id: clinic.id, user_id: u.id, appointment_date: day(5), appointment_time: '12:00:00', service_type: 'Checkup', notes: null, status: 'pending', responded_at: null, created_at: ts(0), updated_at: ts(0), clinic_name: clinic.name, pet_name: pet.name, pet_species: pet.species, owner_name: 'Dummy Owner' });
      return `Booked a pending checkup for ${pet.name}`;
    } },
    { id: 'add-notification', label: 'Add a notification', run(t, u) {
      list(t, 'notifications').push({ id: rid(), profile_id: u.id, type: 'reminder', title: 'Dev notification', message: 'Added from the dev toolbar.', read: false, action_url: null, data: {}, created_at: ts(0) });
      return 'Added an unread notification';
    } },
  ],
  clinic: [
    { id: 'pending-request', label: 'Create a pending appointment', run(t) {
      const pet = t._pets[0];
      t._requests.push({ id: rid(), clinic_id: 'c1111111-1111-4111-8111-111111111111', pet_id: pet.id, pet_name: pet.name, pet_species: pet.species, pet_breed: pet.breed, owner_id: pet.owner_id, owner_name: pet.owner_name, owner_phone: pet.owner_phone, owner_email: pet.owner_email, service_type: 'Checkup', preferred_date: day(3), preferred_time_slot: '13:00:00', notes: 'Added from the dev toolbar.', status: 'pending', rejection_reason: null, approved_date: null, approved_time: null, assigned_staff_id: null, proposed_date: null, proposed_time: null, proposed_at: null, proposed_by: null, created_at: ts(0), updated_at: ts(0), responded_at: null, subscription_active: true });
      return `Added a pending request for ${pet.name}`;
    } },
    { id: 'add-notification', label: 'Add a notification', run(t, u) {
      list(t, 'notifications').push({ id: rid(), profile_id: u.id, type: 'appointment_request', title: 'Dev notification', message: 'Added from the dev toolbar.', read: false, action_url: '/app/appointments', data: {}, created_at: ts(0) });
      return 'Added an unread notification';
    } },
  ],
  dashboard: [
    { id: 'pending-clinic', label: 'Add a pending clinic request', run(t) {
      const n = list(t, 'clinic_onboarding_requests').length + 1;
      list(t, 'clinic_onboarding_requests').push({ id: rid(), user_id: rid(), clinic_id: null, email: `new.clinic${n}@example.invalid`, first_name: 'New', last_name: `Clinic ${n}`, full_name: `New Clinic ${n} Owner`, phone: '01099999999', requested_access: 'owner', requested_role: 'owner', status: 'pending', clinic_payload: { name: `Dev Vet Center ${n}`, governorate: 'Cairo', address: '1 Dummy Rd' }, created_at: ts(0), updated_at: ts(0) });
      return `Added pending clinic request ${n}`;
    } },
    { id: 'support-ticket', label: 'Add an open support ticket', run(t) {
      const pid = list(t, 'profiles')[0]?.id;
      list(t, 'support_requests').push({ id: rid(), profile_id: pid, subject: 'Dev ticket ' + Math.floor(Math.random() * 900 + 100), message: 'Added from the dev toolbar.', status: 'open', response: null, closed_at: null, created_at: ts(0) });
      return 'Added an open support ticket';
    } },
  ],
};

// the live user app has the same dummy people and actions as the owner app
// live app: flip the start-up gate (aleef_prelaunch_status) to see the other screens; Reset dummy data restores "open"
const gate = (id, label, msg) => ({ id: 'gate-' + id, label, run(t) { t.__gate = id; return msg + ' (reload the app)'; } });
actions.live = [...actions.owner,
  gate('private', 'Gate: private pre-launch', 'Gate set to private pre-launch'),
  gate('coming_soon', 'Gate: coming soon', 'Gate set to coming soon'),
  gate('maintenance', 'Gate: maintenance', 'Gate set to maintenance'),
  gate('live', 'Gate: open (default)', 'Gate set to open'),
];
