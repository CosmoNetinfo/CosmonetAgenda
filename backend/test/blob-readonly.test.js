// Test: token sola lettura, /api/app-posts, seed 82 post, BlobStore privato
// con client finto in memoria (nessuna rete, nessun segreto vero).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';
import { BlobStore } from '../src/blob-store.js';
import { loadSeedPosts } from '../src/seed.js';
import { toAppPosts } from '../src/posts.js';

const TOKEN = randomBytes(24).toString('hex');
const READ_TOKEN = randomBytes(24).toString('hex');
const auth = { authorization: `Bearer ${TOKEN}` };
const readAuth = { authorization: `Bearer ${READ_TOKEN}` };
const json = { ...auth, 'content-type': 'application/json' };
const readJson = { ...readAuth, 'content-type': 'application/json' };

async function withServer(options, fn) {
  const server = createApp(options);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

// Errore come quello vero di @vercel/blob: la classe non imposta
// err.name (resta "Error"), niente status HTTP, solo messaggio.
class BlobPreconditionFailedError extends Error {
  constructor() { super('Vercel Blob: Precondition failed: ETag mismatch.'); }
}

// Client @vercel/blob finto: verifica access privato/no-cache/overwrite.
// Come il vero: get() restituisce l'etag dell'header HTTP (formato weak
// W/"..."), head() e put() usano l'etag canonico; ifMatch con l'etag di
// get() fallisce. Era il bug che bloccava le scritture in produzione.
class FakeBlob {
  constructor() { this.map = new Map(); this.version = 0; this.onPut = null; }
  async get(pathname, options) {
    assert.equal(options.access, 'private');
    assert.equal(options.useCache, false);
    const entry = this.map.get(pathname);
    if (!entry) return null;
    return {
      statusCode: 200,
      stream: new Response(entry.text).body,
      blob: { pathname, etag: `W/"${entry.etag}"` },
    };
  }
  async head(pathname) {
    const entry = this.map.get(pathname);
    if (!entry) throw new Error('Vercel Blob: The requested blob does not exist');
    return { pathname, etag: entry.etag };
  }
  async list({ prefix }) {
    return {
      blobs: [...this.map.keys()]
        .filter((p) => p.startsWith(prefix))
        .map((pathname) => ({ pathname, etag: this.map.get(pathname).etag })),
      hasMore: false,
    };
  }
  async put(pathname, body, options) {
    assert.equal(options.access, 'private');
    assert.equal(options.addRandomSuffix, false);
    assert.equal(options.cacheControlMaxAge, 60);
    if (this.onPut) { const hook = this.onPut; this.onPut = null; hook(this, pathname); }
    const existing = this.map.get(pathname);
    if (existing && options.allowOverwrite === false) {
      throw new Error('Blob already exists');
    }
    if (options.ifMatch && existing && options.ifMatch !== existing.etag) {
      throw new BlobPreconditionFailedError();
    }
    const etag = `etag-${++this.version}`;
    this.map.set(pathname, { text: String(body), etag });
    return { pathname, etag };
  }
}

test('seed: 82 post mappati da dati.json, round-trip formato app', async () => {
  const seed = JSON.parse(await readFile(new URL('../data/seed-posts.json', import.meta.url), 'utf8'));
  const source = JSON.parse(await readFile(
    new URL('../../app/src/main/assets/dati.json', import.meta.url), 'utf8'));
  assert.equal(seed.length, 82);
  assert.equal(new Set(seed.map((p) => p.id)).size, 82);
  seed.forEach((post, i) => {
    const item = source[i];
    assert.equal(post.id, `fb-${item.id}`);
    assert.equal(post.externalId, item.id);
    assert.equal(post.title, item.testo.split(/\r?\n/)[0].trim());
    assert.equal(post.body, item.testo);
    assert.equal(post.channel, 'facebook');
    assert.equal(post.status, item.data < '2026-12-17' ? 'published' : 'scheduled');
    assert.equal(post.scheduledAt, `${item.data}T${item.ora}:00+01:00`);
    assert.equal(post.rubrica, item.rubrica);
    assert.equal(post.imageName, item.immagine);
    assert.equal(post.imageUrl, null);
  });
  // Il formato app ricostruisce esattamente i campi originali.
  const app = toAppPosts(seed);
  assert.equal(app.length, 82);
  for (const item of source) {
    const found = app.find((p) => p.id === item.id);
    assert.deepEqual(
      { data: found.data, ora: found.ora, rubrica: found.rubrica, immagine: found.immagine, testo: found.testo },
      { data: item.data, ora: item.ora, rubrica: item.rubrica, immagine: item.immagine, testo: item.testo },
    );
    assert.equal(found.imageUrl, null);
    assert.equal(found.status, 'scheduled');
  }
});

test('app-posts: data/ora Europe/Rome, id esterno, fallback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cosmonet-agenda-'));
  await withServer({
    token: TOKEN, readToken: READ_TOKEN,
    dataFile: join(dir, 'posts.json'), auditFile: join(dir, 'audit.log'),
    seedPosts: [
      {
        id: 'estate', title: 'Estate', body: 'Testo estate', channel: 'facebook',
        status: 'scheduled', scheduledAt: '2026-07-01T08:00:00.000Z', // 10:00 a Roma (CEST)
        rubrica: 'Quiz', imageName: 'quiz.jpg', imageUrl: 'https://example.com/quiz.jpg',
        externalId: '123_456', tags: [], url: null, notes: '',
        createdAt: '2026-12-17T00:00:00+01:00', updatedAt: '2026-12-17T00:00:00+01:00',
      },
      {
        id: 'senza-data', title: 'Bozza', body: '', channel: 'facebook', status: 'draft',
        scheduledAt: null, rubrica: '', imageName: '', imageUrl: null, externalId: null,
        tags: [], url: null, notes: '',
        createdAt: '2026-12-17T00:00:00+01:00', updatedAt: '2026-12-17T00:00:00+01:00',
      },
    ],
  }, async (base) => {
    const res = await fetch(`${base}/api/app-posts`, { headers: readAuth });
    assert.equal(res.status, 200);
    const posts = await res.json();
    assert.ok(Array.isArray(posts));
    assert.deepEqual(posts[0], {
      data: '2026-07-01', ora: '10:00', rubrica: 'Quiz', id: '123_456',
      agendaId: 'estate', externalId: '123_456', channel: 'facebook', title: 'Estate',
      immagine: 'quiz.jpg', testo: 'Testo estate',
      imageUrl: 'https://example.com/quiz.jpg', status: 'scheduled',
      cancelledAt: null, cancellationRequestedAt: null,
    });
    assert.deepEqual(posts[1], {
      data: '', ora: '', rubrica: '', id: 'senza-data',
      agendaId: 'senza-data', externalId: null, channel: 'facebook', title: 'Bozza',
      immagine: '', testo: '', imageUrl: null, status: 'draft',
      cancelledAt: null, cancellationRequestedAt: null,
    });
    assert.equal((await fetch(`${base}/api/app-posts`)).status, 401);
  });
});

test('token sola lettura: GET sì, scrittura e MCP 403', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cosmonet-agenda-'));
  await withServer({
    token: TOKEN, readToken: READ_TOKEN,
    dataFile: join(dir, 'posts.json'), auditFile: join(dir, 'audit.log'),
  }, async (base) => {
    const created = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ id: 'p1', title: 'Uno', rubrica: 'Vignetta' }),
    });
    assert.equal(created.status, 201);

    assert.equal((await fetch(`${base}/api/posts`, { headers: readAuth })).status, 200);
    assert.equal((await fetch(`${base}/api/posts/p1`, { headers: readAuth })).status, 200);
    assert.equal((await fetch(`${base}/api/app-posts`, { headers: readAuth })).status, 200);

    const post = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: readJson, body: JSON.stringify({ title: 'No' }),
    });
    assert.equal(post.status, 403);
    const patch = await fetch(`${base}/api/posts/p1`, {
      method: 'PATCH', headers: readJson, body: JSON.stringify({ status: 'published' }),
    });
    assert.equal(patch.status, 403);
    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST', headers: readJson,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(mcp.status, 403, 'il read token non può usare MCP, nemmeno in lettura');

    // Testo lungo: oltre il vecchio limite 64 KB, dentro i 256 KB.
    const long = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ id: 'lungo', title: 'Lungo', body: 'x'.repeat(100_000) }),
    });
    assert.equal(long.status, 201);
    const tooLong = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ id: 'troppo', title: 'Troppo', body: 'x'.repeat(300_000) }),
    });
    assert.equal(tooLong.status, 413);

    const health = await (await fetch(`${base}/healthz`)).json();
    assert.equal(health.storage, 'file');
    assert.equal(health.configured, true);
    assert.equal(health.writeConfigured, true);
    assert.equal(health.readConfigured, true);
    assert.ok(!JSON.stringify(health).includes(TOKEN));
    assert.ok(!JSON.stringify(health).includes(READ_TOKEN));
  });
});

test('Blob privato: seed al primo avvio, persistenza, audit, nuovi campi', async () => {
  const fake = new FakeBlob();
  const options = {
    token: TOKEN, readToken: READ_TOKEN, blobClient: fake, seedPosts: loadSeedPosts(),
  };
  await withServer(options, async (base) => {
    const health = await (await fetch(`${base}/healthz`)).json();
    assert.equal(health.storage, 'blob');
    assert.equal(health.configured, true);

    const app = await (await fetch(`${base}/api/app-posts`, { headers: readAuth })).json();
    assert.equal(app.length, 82);
    assert.ok(fake.map.has('agenda/posts.json'), 'seed scritto su Blob privato');

    const created = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: json,
      body: JSON.stringify({
        id: 'nuovo', title: 'Nuovo', body: 'Testo', channel: 'facebook',
        status: 'scheduled', scheduledAt: '2027-01-10T10:00:00+01:00',
        rubrica: 'Quiz', imageName: 'quiz.jpg',
        imageUrl: 'https://example.com/quiz.jpg', externalId: '999_111',
      }),
    });
    assert.equal(created.status, 201);
    const post = await created.json();
    assert.equal(post.rubrica, 'Quiz');
    assert.equal(post.imageName, 'quiz.jpg');
    assert.equal(post.imageUrl, 'https://example.com/quiz.jpg');
    assert.equal(post.externalId, '999_111');

    for (const badBody of [
      { title: 'X', imageUrl: 'http://example.com/x.jpg' },
      { title: 'X', imageName: '../segreto.jpg' },
      { title: 'X', externalId: 'id con spazi' },
    ]) {
      const res = await fetch(`${base}/api/posts`, {
        method: 'POST', headers: json, body: JSON.stringify(badBody),
      });
      assert.equal(res.status, 400, JSON.stringify(badBody));
    }

    const audit = fake.map.get('agenda/audit.jsonl')?.text ?? '';
    assert.match(audit, /post\.create/);
    assert.ok(!audit.includes(TOKEN) && !audit.includes(READ_TOKEN));
  });

  // Nuova istanza sullo stesso Blob: 83 post, nessun re-seed che sovrascrive.
  await withServer(options, async (base) => {
    const list = await (await fetch(`${base}/api/posts?limit=500`, { headers: readAuth })).json();
    assert.equal(list.total, 83);
  });
});

test('BlobStore: conflitto ETag => ricarica e riprova senza perdere scritture', async () => {
  const fake = new FakeBlob();
  const store = new BlobStore({ client: fake, seedPosts: [] });
  await store.list(); // crea agenda/posts.json vuoto
  // Simula un'altra istanza che scrive tra la nostra get e la put.
  fake.onPut = (blob, pathname) => {
    if (pathname !== 'agenda/posts.json') return;
    const doc = JSON.parse(blob.map.get(pathname).text);
    doc.posts.push({ id: 'altra-istanza', title: 'Altro', updatedAt: '2026-12-17T00:00:00Z' });
    blob.map.set(pathname, { text: JSON.stringify(doc), etag: 'etag-esterno' });
  };
  const { createPost } = await import('../src/posts.js');
  await store.mutate((posts) => createPost(posts, { id: 'mio', title: 'Mio' }, 'rest'));
  const ids = (await store.list()).map((p) => p.id).sort();
  assert.deepEqual(ids, ['altra-istanza', 'mio']);
});

test('BlobStore: scrittura ok anche se etag get() è weak e head() manca', async () => {
  // Client senza head(): ifMatch con etag weak fallisce sempre, ma il
  // contenuto non cambia tra un tentativo e l'altro, quindi il fallback
  // a contenuto invariato deve far riuscire la scrittura (bug produzione
  // 17 dicembre 2026: upsert MCP "Errore interno", post mai entrato).
  const fake = new FakeBlob();
  fake.head = undefined;
  const store = new BlobStore({ client: fake, seedPosts: [] });
  await store.list(); // crea agenda/posts.json vuoto
  const { createPost } = await import('../src/posts.js');
  const created = await store.mutate((posts) => createPost(posts, { id: 'prova', title: 'Prova' }, 'mcp'));
  assert.equal(created.id, 'prova');
  assert.deepEqual((await store.list()).map((p) => p.id), ['prova']);
  // Seconda scrittura (audit già esistente): deve riuscire anche lei.
  await store.mutate((posts) => createPost(posts, { id: 'prova-2', title: 'Prova 2' }, 'mcp'));
  assert.deepEqual((await store.list()).map((p) => p.id).sort(), ['prova', 'prova-2']);
});
