// Test con node --test (runner nativo, zero dipendenze).
// Il token di test è generato a caso: nessun segreto hardcoded nemmeno qui.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';

const TOKEN = randomBytes(24).toString('hex');
let server;
let base;
let dataFile;
let auditFile;

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cosmonet-agenda-'));
  dataFile = join(dir, 'posts.json');
  auditFile = join(dir, 'audit.log');
  server = createApp({ token: TOKEN, dataFile, auditFile });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const auth = { authorization: `Bearer ${TOKEN}` };
const json = { ...auth, 'content-type': 'application/json' };

async function rpc(method, params, headers = json) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST', headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { res, body: await res.json() };
}

test('healthz pubblico, API senza token = 401', async () => {
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/api/posts`)).status, 401);
  assert.equal((await fetch(`${base}/api/posts`, {
    headers: { authorization: 'Bearer sbagliato-sbagliato-sbagliato' },
  })).status, 401);
  const { res } = await rpc('tools/list', {}, { 'content-type': 'application/json' });
  assert.equal(res.status, 401, 'anche MCP richiede lo stesso Bearer');
});

test('REST: crea, elenca, leggi, aggiorna con PATCH', async () => {
  const create = await fetch(`${base}/api/posts`, {
    method: 'POST', headers: json,
    body: JSON.stringify({
      id: 'vignetta-1', title: 'Vignetta Cosmo e Cosma', body: 'Testo',
      channel: 'facebook', status: 'scheduled',
      scheduledAt: '2026-12-20T10:00:00+01:00', tags: ['vignetta'],
    }),
  });
  assert.equal(create.status, 201);
  const post = await create.json();
  assert.equal(post.id, 'vignetta-1');
  assert.equal(post.scheduledAt, '2026-12-20T09:00:00.000Z');

  const dup = await fetch(`${base}/api/posts`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ id: 'vignetta-1', title: 'Duplicato' }),
  });
  assert.equal(dup.status, 409);

  const list = await (await fetch(`${base}/api/posts?status=scheduled&channel=facebook`, { headers: auth })).json();
  assert.equal(list.total, 1);
  assert.equal(list.posts[0].title, 'Vignetta Cosmo e Cosma');

  const patch = await fetch(`${base}/api/posts/vignetta-1`, {
    method: 'PATCH', headers: json,
    body: JSON.stringify({ status: 'published' }),
  });
  assert.equal(patch.status, 200);
  assert.equal((await patch.json()).status, 'published');

  const one = await (await fetch(`${base}/api/posts/vignetta-1`, { headers: auth })).json();
  assert.equal(one.status, 'published');
  assert.equal((await fetch(`${base}/api/posts/non-esiste`, { headers: auth })).status, 404);
});

test('validazione: campi extra e token Facebook rifiutati', async () => {
  const cases = [
    { title: 'X', facebookToken: 'non-deve-passare' },
    { title: 'X', access_token: 'non-deve-passare' },
    { title: 'X', campoInventato: 1 },
    { body: 'senza titolo' },
    { title: 'X', channel: 'myspace' },
    { title: 'X', url: 'javascript:alert(1)' },
  ];
  for (const body of cases) {
    const res = await fetch(`${base}/api/posts`, {
      method: 'POST', headers: json, body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const notJson = await fetch(`${base}/api/posts`, {
    method: 'POST', headers: { ...auth, 'content-type': 'text/plain' }, body: 'ciao',
  });
  assert.equal(notJson.status, 415);
});

test('MCP: initialize, tools/list, upsert_post, list_posts, stats', async () => {
  const init = await rpc('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(init.body.result.serverInfo.name, 'cosmonet-agenda');

  const tools = await rpc('tools/list');
  assert.deepEqual(
    tools.body.result.tools.map((t) => t.name),
    ['list_posts', 'upsert_post', 'cancellations', 'stats'],
  );

  const upsert = await rpc('tools/call', {
    name: 'upsert_post',
    arguments: { id: 'quiz-2', title: 'Quiz PC lento', channel: 'facebook', status: 'draft' },
  });
  assert.equal(upsert.body.result.isError, false);
  assert.equal(upsert.body.result.structuredContent.id, 'quiz-2');

  // Secondo upsert con stesso id = aggiornamento, non duplicato.
  const upsert2 = await rpc('tools/call', {
    name: 'upsert_post',
    arguments: { id: 'quiz-2', title: 'Quiz PC lento (v2)', status: 'scheduled', scheduledAt: new Date(Date.now() + 86400000).toISOString() },
  });
  assert.equal(upsert2.body.result.structuredContent.title, 'Quiz PC lento (v2)');

  const list = await rpc('tools/call', { name: 'list_posts', arguments: { q: 'quiz' } });
  assert.equal(list.body.result.structuredContent.total, 1);

  const stats = await rpc('tools/call', { name: 'stats', arguments: {} });
  const s = stats.body.result.structuredContent;
  assert.equal(s.total, 2);
  assert.equal(s.byStatus.published, 1);
  assert.equal(s.byStatus.scheduled, 1);
  assert.equal(s.nextScheduled.id, 'quiz-2');

  const unknown = await rpc('tools/call', { name: 'pubblica_su_facebook', arguments: {} });
  assert.equal(unknown.body.error.code, -32602);

  const badArgs = await rpc('tools/call', {
    name: 'upsert_post', arguments: { title: 'X', facebookToken: 'no' },
  });
  assert.equal(badArgs.body.result.isError, true);
});

test('persistenza su file JSON + audit log senza token', async () => {
  const stored = JSON.parse(await readFile(dataFile, 'utf8'));
  assert.equal(stored.posts.length, 2);

  const audit = await readFile(auditFile, 'utf8');
  assert.match(audit, /post\.create/);
  assert.match(audit, /post\.update/);
  assert.ok(!audit.includes(TOKEN), 'il token non deve finire nell\'audit log');

  // Nuova istanza sullo stesso file: i dati ci sono ancora.
  const server2 = createApp({ token: TOKEN, dataFile, auditFile });
  await new Promise((r) => server2.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server2.address().port}/api/posts`, { headers: auth });
    assert.equal((await res.json()).total, 2);
  } finally {
    server2.close();
  }
});

test('senza AGENDA_TOKEN le API sono chiuse (fail-closed)', async () => {
  const bare = createApp({ token: '', dataFile, auditFile });
  await new Promise((r) => bare.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${bare.address().port}/api/posts`, { headers: auth });
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, 'server_misconfigured');
  } finally {
    bare.close();
  }
});
