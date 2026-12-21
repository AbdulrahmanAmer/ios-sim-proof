const ts = (n) => new Date(Date.now() + n * 86400000).toISOString();
const day = (n) => ts(n).slice(0, 10);
const upsert = (rows, row, key = "id") => { const i = rows.findIndex((x) => x[key] === row[key]); if (i >= 0) rows[i] = row; else rows.push(row); };

export const IDS = {
  omar: "0a000000-0000-4000-8000-0000000000a1",
  laila: "0a000000-0000-4000-8000-0000000000a2",
  rana: "0a000000-0000-4000-8000-0000000000a3",
};
const petId = (who, n) => `0b00000${who}-0000-4000-8000-00000000000${n}`;

const profile = (id, first, last, extra = {}) => ({
  id, first_name: first, last_name: last, full_name: `${first} ${last}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.invalid`,
  phone: "01333333333", phone_e164: "+201333333333", phone_verified_at: ts(-10), referral_code: `${first.toUpperCase()}-3456`, wallet_balance: 0, referral_input: null,
  preferences: { email_alerts: true, sms_alerts: false, push_notifications: true }, language: "en", status: "active", avatar_url: null, updated_at: ts(-1), ...extra,
});
const pet = (id, owner, ownerName, name, species, breed, gender) => ({
  id, owner_id: owner, owner_name: ownerName, name, species, breed, gender, color: "Grey", age: 2, weight: 5, date_of_birth: day(-800), status: "active",
  picture_url: null, qr_code_url: null, last_visit: null, medical_history: null, vaccination_records: null, created_at: ts(-20), updated_at: ts(-4),
});

export function extraPersonas(base) {
  const mkUser = (id, email, first, last) => ({ ...base.user, id, email, user_metadata: { first_name: first, last_name: last } });
  const mine = (who, owner, ownerName, first, last, names) => ({ owner, rows: names.map(([name, species, breed, gender], i) => pet(petId(who, i + 1), owner, ownerName, name, species, breed, gender)) });
  return [
    {
      id: "omar", label: "Omar Nonmember", role: "owner, 2 pets, no membership",
      user: mkUser(IDS.omar, "omar.nonmember@example.invalid", "Omar", "Nonmember"),
      apply(t) {
        const p = mine(1, IDS.omar, "Omar Nonmember", "Omar", "Nonmember", [["Biscuit", "dog", "Beagle", "male"], ["Sesame", "cat", "Siamese", "female"]]);
        upsert(t.profiles, profile(IDS.omar, "Omar", "Nonmember"));
        for (const r of p.rows) upsert(t.pets, r);
        t.memberships = t.memberships.filter((m) => m.user_id !== IDS.omar);
      },
    },
    {
      id: "laila", label: "Laila Expired", role: "owner, 2 pets, newest membership row expired but still 'active' (audit C6)",
      user: mkUser(IDS.laila, "laila.expired@example.invalid", "Laila", "Expired"),
      apply(t) {
        const p = mine(2, IDS.laila, "Laila Expired", "Laila", "Expired", [["Cleo", "cat", "Persian", "female"], ["Bolt", "dog", "Husky", "male"]]);
        upsert(t.profiles, profile(IDS.laila, "Laila", "Expired"));
        for (const r of p.rows) upsert(t.pets, r);
        const older = { id: "0c000000-0000-4000-8000-0000000000b1", user_id: IDS.laila, plan_name: "Family", status: "active", price: 1200, start_date: day(-200), expiry_date: day(165), auto_renew: false, created_at: ts(-200) };
        const newest = { id: "0c000000-0000-4000-8000-0000000000b2", user_id: IDS.laila, plan_name: "Solo", status: "active", price: 499, start_date: day(-380), expiry_date: day(-15), auto_renew: false, created_at: ts(-10) };
        upsert(t.memberships, older); upsert(t.memberships, newest);
        for (const r of p.rows) upsert(t.membership_pets, { membership_id: older.id, pet_id: r.id, created_at: ts(-200) }, "pet_id");
      },
    },
    {
      id: "rana", label: "Rana Restricted", role: "suspended account (account-restricted screen)",
      user: mkUser(IDS.rana, "rana.restricted@example.invalid", "Rana", "Restricted"),
      apply(t) {
        upsert(t.profiles, profile(IDS.rana, "Rana", "Restricted", { status: "suspended" }));
        upsert(t.account_actions, { id: "0d000000-0000-4000-8000-0000000000c1", user_id: IDS.rana, action_type: "suspended", reason: "Dummy reason: repeated no-shows", acted_by: "0e000000-0000-4000-8000-0000000000d1", support_request_id: null, created_at: ts(-2) });
      },
    },
  ];
}
