import { CLINIC, SECOND_CLINIC } from './lib.mjs';

export const live = [];

const { personasFor: originalPersonas } = await import(new URL('../../../preview/devbar/personas.mjs?original', import.meta.url).href);

const person = (seed, id, number, first, last, profile, extra = {}) => {
  const uid = 'bbbbbbbb-0000-4000-8000-0000000000' + number;
  const email = (first + '.' + last).toLowerCase() + '@example.invalid';
  const name = first + ' ' + last;
  return {
    id, label: name, role: id, user: { ...seed.user, id: uid, email, user_metadata: { full_name: name }, ...extra },
    apply(tables) { if (!tables.profiles.some((row) => row.id === uid)) tables.profiles.push({ id: uid, email, full_name: name }); },
    rpc: { get_my_profile: () => ({ id: uid, email, full_name: name, first_name: first, last_name: last, avatar_url: null, role: 'owner', clinic_id: CLINIC, phone: '01012345678', job_title: 'Owner', preferences: {}, language: 'en', membership_status: 'active', clinic_name: 'Nile Paws Clinic', ...profile }) },
  };
};
const newcomer = (seed, id, number, first, last) => {
  const { rpc, ...entry } = person(seed, id, number, first, last, {});
  return entry;
};
const choices = [{ clinic_id: CLINIC, clinic_name: 'Nile Paws Clinic', role: 'owner' }, { clinic_id: SECOND_CLINIC, clinic_name: 'Nile Paws Zamalek', role: 'owner' }];

export function personasFor(app, seed) {
  const list = [
    ...originalPersonas(app, seed),
    person(seed, 'rejected', '01', 'Rana', 'Refused', { membership_status: 'rejected' }),
    person(seed, 'deleted', '02', 'Dalia', 'Deleted', { membership_status: 'deleted' }),
    person(seed, 'suspended', '03', 'Samir', 'Suspended', { membership_status: 'suspended' }),
    person(seed, 'twoClinics', '04', 'Tamer', 'Twoclinics', { commercial_scope: true, choose_clinic_branch: true, clinic_branch_choices: choices }),
    person(seed, 'manager', '05', 'Mona', 'Manager', { commercial_scope: true, choose_clinic_branch: false, clinic_branch_choices: choices }, { organization: true }),
    person(seed, 'grantOnly', '06', 'Gamal', 'Grantonly', { membership_status: 'suspended' }, { exportGrant: true }),
    newcomer(seed, 'invited', '07', 'Ines', 'Invited'),
    newcomer(seed, 'signer', '08', 'Sami', 'Signer'),
  ];
  live.push(...list.map((entry) => ({
    ...entry,
    rpc: { ...entry.rpc, get_my_profile: (args, tables, user) => ({ ...(entry.rpc?.get_my_profile ?? seed.rpc.get_my_profile)(args, tables, user), language: tables.profiles.find((row) => row.id === user.id)?.language ?? 'en' }) },
  })));
  return live;
}
