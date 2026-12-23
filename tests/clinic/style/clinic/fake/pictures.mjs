import { readFileSync } from 'node:fs';
import { clinicOf, fail, isStaffOf, ok } from './lib.mjs';

export const PICTURE_BUCKET = 'pet-images';
const BASE = (process.env.CLINIC_FAKE_SUPABASE_URL ?? "http://127.0.0.1:9100") + '/storage/v1/object/public/' + PICTURE_BUCKET + '/';
const SEEN_STATUSES = ['pending', 'scheduled', 'approved', 'confirmed', 'counter_proposed', 'in_progress', 'completed'];
const LIMIT = 100;
const [CAT, DOG, FACE] = ['a1111111-1111-4111-8111-111111111111', 'a2222222-2222-4222-8222-222222222222', 'a3333333-3333-4333-8333-333333333333'];
const OWNERS = { [CAT]: 'b1111111-1111-4111-8111-111111111111', [DOG]: 'b2222222-2222-4222-8222-222222222222', [FACE]: 'b3333333-3333-4333-8333-333333333333' };
const photoOf = (pet) => 'verified/' + OWNERS[pet] + '/' + pet + '.jpg';
const cutOf = (pet) => OWNERS[pet] + '/cutouts/' + pet + '-1a2b3c4d5e6f7a8b-3.webp';
const edges = (more) => ({ touchLeft: 0, touchRight: 0, touchLeftFrom: 1, touchRightFrom: 1, ...more });

const record = (pet, status, more) => ({ v: 1, engine: 3, status, url: status === 'cut' ? BASE + cutOf(pet) : null, source: BASE + photoOf(pet), ...more });

export const pictureState = () => ({
  [CAT]: { photo: BASE + photoOf(CAT), cutout: record(CAT, 'cut', { w: 768, h: 512, box: [0.3203, 0.2539, 0.6224, 1], head: [0.3906, 0.2558, 0.6016, 0.593], color: '#7c7d7d', metrics: edges({ skullAt: 0.337 }) }) },
  [DOG]: { photo: BASE + photoOf(DOG), cutout: record(DOG, 'cut', { image: null, w: 768, h: 512, box: [0.3073, 0.3613, 0.6641, 0.8125], head: [0.3125, 0.3613, 0.4531, 0.593], color: '#8e8475', metrics: edges({ skullAt: 0.383 }) }) },
  [FACE]: { photo: BASE + photoOf(FACE), cutout: record(FACE, 'framed', { w: 480, h: 480, box: [0.025, 0.0208, 0.9917, 1], head: [0.25, 0.025, 0.925, 0.744], color: '#7c7d7d', metrics: edges() }) },
});

export const pictureBytes = (picture) => readFileSync(new URL('./pictures/' + picture, import.meta.url));
const file = (name, mime, picture) => ({ bucket: PICTURE_BUCKET, name, mime, picture });
export const pictureObjects = () => [
  file(photoOf(CAT), 'image/jpeg', 'cat-daffodils.jpg'), file(cutOf(CAT), 'image/webp', 'cat-daffodils.cut.webp'),
  file(photoOf(DOG), 'image/jpeg', 'beagle-street-bicycle.jpg'), file(cutOf(DOG), 'image/webp', 'beagle-street-bicycle.cut.webp'),
  file(photoOf(FACE), 'image/jpeg', 'cat-face.jpg'),
];

const booked = (t, clinicId, petId) => [...t._appts, ...t._requests, ...t._followUps].some((row) => (row.pet_id ?? row.patient_id) === petId && (row.clinic_id ?? row.inferred_clinic_id) === clinicId
  && SEEN_STATUSES.includes(row.status) && !row.trashed_at && row.owner_confirmation_status !== 'declined' && (!row.is_follow_up || row.owner_confirmation_status === 'confirmed'));
const maySee = (t, clinicId, petId) => t._pets.some((pet) => pet.id === petId) && (t._scanned.some((row) => row.clinic_id === clinicId && row.pet_id === petId) || booked(t, clinicId, petId));
const open = (ctx, clinicId) => isStaffOf(ctx, clinicId) && clinicOf(ctx.t, clinicId)?.status === 'active';

export const mayReadPicture = (ctx, name) => ctx.t._pets.some((pet) => {
  const { photo, cutout } = ctx.t._pictures[pet.id] ?? {};
  return [photo, cutout?.url].includes(BASE + name) && ctx.t.clinics.some((clinic) => open(ctx, clinic.id) && maySee(ctx.t, clinic.id, pet.id));
});

export const pictures = {
  get_clinic_pet_pictures: ({ p_clinic_id: clinicId, p_pet_ids: ids }, ctx) => {
    if (!open(ctx, clinicId)) return fail("refused", 'ACCESS_DENIED');
    if ((ids ?? []).length > LIMIT) return fail("refused", 'TOO_MANY_PETS');
    return ok([...new Set(ids ?? [])].filter((id) => maySee(ctx.t, clinicId, id)).map((id) => ({ pet_id: id, photo: null, cutout: null, ...ctx.t._pictures[id] })));
  },
};
