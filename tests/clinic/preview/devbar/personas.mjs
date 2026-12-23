// Dummy users ("personas") the dev toolbar can sign in as. First entry of each app is the default.
// A persona = an auth user + a table patch (apply, idempotent) + optional rpc overrides.
// Loaded by fake-supabase.mjs. Invented people only.
const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const mkUser = (base, id, email, meta) => ({ ...base, id, email, user_metadata: meta });
const upsert = (rows, row, key = 'id') => { const i = rows.findIndex((x) => x[key] === row[key]); if (i >= 0) rows[i] = row; else rows.push(row); };

export function personasFor(app, seed) {
  const base = seed.user;
  if (app === 'owner' || app === 'live') {
    const K = '44444444-4444-4444-8444-444444444444';
    const N = '33333333-3333-4333-8333-333333333333';
    // live app only: an owner with no phone on file is sent to /complete-profile by OwnerLayout
    const noPhone = app === 'live' ? [{
      id: 'nophone', label: 'Nour Newcomer', role: 'no phone yet (complete-profile screen)',
      user: mkUser(base, N, 'nour.newcomer@example.invalid', { first_name: 'Nour', last_name: 'Newcomer' }),
      apply(t) { upsert(t.profiles, { id: N, first_name: 'Nour', last_name: 'Newcomer', full_name: 'Nour Newcomer', email: 'nour.newcomer@example.invalid', phone: null, phone_e164: null, phone_verified_at: null, referral_code: 'NOUR-9012', wallet_balance: 0, referral_input: null, preferences: { email_alerts: true, sms_alerts: false, push_notifications: true }, language: 'en', status: 'active', avatar_url: null, updated_at: ts(-1) }); },
    }] : [];
    return [
      { id: 'dina', label: 'Dina Sample', role: 'owner (2 pets)', user: base, apply() {} },
      {
        id: 'karim', label: 'Karim Example', role: 'new owner (no pets)',
        user: mkUser(base, K, 'karim.owner@example.invalid', { first_name: 'Karim', last_name: 'Example' }),
        apply(t) {
          upsert(t.profiles, { id: K, first_name: 'Karim', last_name: 'Example', full_name: 'Karim Example', email: 'karim.owner@example.invalid', phone: '01222222222', phone_e164: '+201222222222', phone_verified_at: ts(-5), referral_code: 'KARIM-5678', wallet_balance: 0, referral_input: null, preferences: { email_alerts: true, sms_alerts: false, push_notifications: true }, language: 'en', status: 'active', avatar_url: null, updated_at: ts(-1) });
        },
      },
      ...noPhone,
    ];
  }
  if (app === 'clinic') {
    const C1 = 'c1111111-1111-4111-8111-111111111111';
    const mk = (id, uid, full, first, last, role, job, status = 'active', roleLabel = `clinic ${role}`) => {
      const email = `${first.toLowerCase()}.${last.toLowerCase()}@example.invalid`;
      const profile = { id: uid, email, full_name: full, first_name: first, last_name: last, avatar_url: null, role, clinic_id: C1, phone: '01012345678', job_title: job, preferences: {}, language: 'en', membership_status: status, clinic_name: 'Nile Paws Clinic' };
      return { id, label: full, role: roleLabel, user: mkUser(base, uid, email, { full_name: full }), apply(t) { upsert(t.profiles, { id: uid, email, full_name: full }); }, rpc: { get_my_profile: () => profile } };
    };
    return [
      { id: 'owner', label: 'Dr. Dummy Vet', role: 'clinic owner', user: base, apply() {} }, // seed's own get_my_profile (role owner)
      mk('vet', '55555555-5555-4555-8555-555555555555', 'Dr. Sample Vet', 'Sample', 'Vet', 'veterinarian', 'Veterinarian'),
      mk('tech', '66666666-6666-4666-8666-666666666666', 'Tarek Technician', 'Tarek', 'Technician', 'technician', 'Technician'),
      mk('recep', '77777777-7777-4777-8777-777777777777', 'Nour Receptionist', 'Nour', 'Receptionist', 'receptionist', 'Receptionist'),
      // membership_status "pending": the clinic app sends this user to /pending-approval (AuthContext.resolveAuthState)
      mk('pending', 'aaaaaaaa-7777-4777-8777-777777777778', 'Pia Pending', 'Pia', 'Pending', 'receptionist', 'Receptionist', 'pending', 'awaiting approval (pending-approval screen)'),
    ];
  }
  if (app === 'dashboard') {
    const mk = (id, uid, adminId, name, email, role) => ({
      id, label: name, role, user: mkUser(base, uid, email, {}),
      apply(t) { upsert(t.admin_users, { id: adminId, auth_user_id: uid, email, name, role, status: 'active', avatar_url: null, is_online: true, last_active: ts(0), created_at: ts(-60) }); },
    });
    return [
      { id: 'super', label: 'Dummy Admin', role: 'super_admin', user: base, apply() {} },
      mk('admin', '88888888-8888-4888-8888-888888888888', 'ad2', 'Ola Admin', 'ola.admin@example.invalid', 'admin'),
      mk('support', '99999999-9999-4999-8999-999999999999', 'ad3', 'Sami Support', 'sami.support@example.invalid', 'support'),
    ];
  }
  return [{ id: 'default', label: 'Dummy user', role: 'user', user: base, apply() {} }];
}
