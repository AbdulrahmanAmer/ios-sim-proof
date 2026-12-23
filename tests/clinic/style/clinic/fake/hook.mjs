import { register } from 'node:module';

globalThis.clinicFake = true;
register('./loader.mjs', import.meta.url);
