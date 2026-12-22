import fs from "node:fs";
import { defaults as suiteDefaults, PET_PICTURE } from "./aleef-user-app.flows/answers.mjs";

const fixture = (name) => fs.readFileSync(new URL("./ios-fixtures/" + name, import.meta.url));
const OBJECT = /^\/storage\/v1\/object\/(?:authenticated\/|public\/)?pet-images\/(.+)$/;
const objectName = (address) => decodeURIComponent(new URL(address, "http://x").pathname).match(OBJECT)?.[1] ?? null;
const publicAddress = (supabaseUrl, name) => supabaseUrl + "/storage/v1/object/public/pet-images/" + name;

export const MASK_PATH = "/cutout/v1/pet-mask";
export const PHOTO_PATH = "/cutout/fixture/pet-photo.jpg";

export function cutoutAnswers({ readPet, maskPng, photoJpeg }) {
  let stored = new Map();
  const photo = (call) => (call.method === "GET" && call.path === PHOTO_PATH ? { status: 200, type: "image/jpeg", base64: photoJpeg.toString("base64") } : null);
  const verified = (call) => {
    if (call.method === "POST" && call.path === "/functions/v1/verify-owner-pet-photo") stored = new Map([[objectName(PET_PICTURE(call.config.supabaseUrl)), { type: "image/jpeg", bytes: call.raw }]]);
    return null;
  };
  const storage = (call) => {
    const name = objectName(call.url);
    if (!name) return null;
    if (call.method === "POST") {
      if (stored.has(name)) return { status: 409, body: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } };
      stored.set(name, { type: call.headers["content-type"], bytes: call.raw });
      return { status: 200, body: { Key: "pet-images/" + name } };
    }
    const file = stored.get(name);
    if (file) return { status: 200, type: file.type, base64: file.bytes.toString("base64") };
    return /\/(cutouts|originals)\//.test(name) ? { status: 404, body: { statusCode: "404", error: "not_found", message: "Object not found" } } : null;
  };
  const mask = async (call) => {
    if (call.method !== "POST" || call.path !== MASK_PATH) return null;
    if (!call.userId) return { status: 401, body: { error: "no token" } };
    const pet = await readPet(call, call.json?.petId);
    if (!pet?.picture_url || pet.owner_id !== call.userId) return { status: 404, body: { error: "not this account's pet" } };
    const image = stored.has(call.json.original) ? publicAddress(call.config.supabaseUrl, call.json.original) : pet.picture_url;
    return {
      status: 200, type: "image/png", base64: maskPng.toString("base64"),
      headers: { "access-control-expose-headers": "X-Cutout-Source, X-Cutout-Image", "x-cutout-source": encodeURIComponent(pet.picture_url), "x-cutout-image": encodeURIComponent(image) },
    };
  };
  return [photo, verified, storage, mask];
}

const readPet = async (call, id) => {
  const r = await fetch(call.upstream + "/rest/v1/pets?id=eq." + encodeURIComponent(id ?? ""), { signal: AbortSignal.timeout(8000) });
  return (await r.json())[0] ?? null;
};

export const defaults = [...cutoutAnswers({ readPet, maskPng: fixture("pet-mask.png"), photoJpeg: fixture("pet-photo.jpg") }), ...suiteDefaults];
