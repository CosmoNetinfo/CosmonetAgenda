// Genera data/seed-posts.json dai dati dell'app Android
// (../app/src/main/assets/dati.json). Deterministico: rieseguirlo con gli
// stessi dati produce lo stesso file. Uso: npm run seed
// Regola stato: data < 2026-12-17 => published, altrimenti scheduled.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sourceFile = resolve(here, '../../app/src/main/assets/dati.json');
const outFile = resolve(here, '../data/seed-posts.json');
const CUTOFF_DATE = '2026-12-17'; // Europe/Rome

// Offset Europe/Rome (es. +01:00) per una data/ora locale, via Intl.
function romeOffset(date, time) {
  const guessUtc = new Date(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Rome', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(guessUtc).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day,
    +parts.hour, +parts.minute, +parts.second);
  const diffMin = Math.round((asUtc - guessUtc.getTime()) / 60_000);
  const sign = diffMin < 0 ? '-' : '+';
  const abs = Math.abs(diffMin);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

const items = JSON.parse(await readFile(sourceFile, 'utf8'));
if (!Array.isArray(items)) throw new Error('dati.json: atteso un array');

const seen = new Set();
const posts = items.map((item) => {
  const externalId = String(item.id ?? '').trim();
  if (!externalId || seen.has(externalId)) throw new Error(`id esterno mancante/duplicato: ${externalId}`);
  seen.add(externalId);
  const body = String(item.testo ?? '');
  const title = (body.split(/\r?\n/)[0] ?? '').trim().slice(0, 200) || String(item.rubrica ?? 'Post');
  return {
    id: `fb-${externalId}`,
    title,
    body,
    channel: 'facebook',
    status: item.data < CUTOFF_DATE ? 'published' : 'scheduled',
    scheduledAt: `${item.data}T${item.ora}:00${romeOffset(item.data, item.ora)}`,
    rubrica: String(item.rubrica ?? ''),
    imageName: String(item.immagine ?? ''),
    imageUrl: null,
    externalId,
    tags: [],
    url: null,
    notes: '',
    createdAt: `${CUTOFF_DATE}T00:00:00+01:00`,
    updatedAt: `${CUTOFF_DATE}T00:00:00+01:00`,
  };
});

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, JSON.stringify(posts, null, 2) + '\n', 'utf8');
console.log(`Seed: ${posts.length} post -> ${outFile}`);
