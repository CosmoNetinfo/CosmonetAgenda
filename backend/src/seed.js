// Seed iniziale: gli 82 post dell'app (data/seed-posts.json, generato da
// scripts/generate-seed.mjs). Caricato solo al primo avvio con storage
// vuoto; dopo, la fonte di verità è lo storage (Blob o file).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let cached = null;

export function loadSeedPosts() {
  if (!cached) {
    const seed = require('../data/seed-posts.json');
    if (!Array.isArray(seed)) throw new Error('data/seed-posts.json: atteso un array di post.');
    cached = seed;
  }
  return structuredClone(cached);
}
