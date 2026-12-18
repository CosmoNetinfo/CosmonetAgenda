// Cancellazione dall'app di Daniele: token app = lettura + solo
// cancel/restore. Cosmo (token scrittura) vede la coda e non può
// riprogrammare un post cancellato senza restore esplicito.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';

const TOKEN = randomBytes(24).toString('hex');
const APP_TOKEN = randomBytes(24).toString('hex');
let server;
let base;

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cosmonet-agenda-cancel-'));
  server = createApp({
    token: TOKEN,
    readToken: APP_TOKEN,
    dataFile: join(dir, 'posts.json'),
    auditFile: join(dir, 'audit.log'),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const writer = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const app = { authorization: `Bearer ${APP_TOKEN}`, 'content-type': 'application/json' };

async function create(body) {
  const res = await fetch(`${base}/api/posts`, {
    method: 'POST', headers: writer, body: JSON.stringify(body),
  });
  assert.equal(res.status, 201);
  return res.json();
}

test('app: canale e agendaId esposti, cancel senza externalId = cancelled', async () => {
  await create({
    id: 'fb-da-cancellare', title: 'Lezione 8', body: 'Testo',
    channel: 'facebook', status: 'scheduled',
    scheduledAt: '2026-12-19T12:00:00Z',
  });
  const list = await (await fetch(`${base}/api/app-posts`, { headers: app })).json();
  const item = list.find((p) => p.agendaId === 'fb-da-cancellare');
  assert.equal(item.channel, 'facebook');
  assert.equal(item.externalId, null);

  const res = await fetch(`${base}/api/app-posts/fb-da-cancellare/cancel`, {
    method: 'POST', headers: app, body: '{}',
  });
  assert.equal(res.status, 200);
  const post = await res.json();
  assert.equal(post.status, 'cancelled');
  assert.equal(post.cancelledBy, 'daniele-app');
  assert.ok(post.cancelledAt);
  assert.equal(post.statusBeforeCancellation, 'scheduled');

  // Idempotente.
  const again = await (await fetch(`${base}/api/app-posts/fb-da-cancellare/cancel`, {
    method: 'POST', headers: app, body: '{}',
  })).json();
  assert.equal(again.status, 'cancelled');
  assert.equal(again.cancelledAt, post.cancelledAt);
});

test('app: post già sulla piattaforma = cancellation_requested', async () => {
  await create({
    id: 'ig-programmato', title: 'Vignetta', channel: 'instagram',
    status: 'scheduled', scheduledAt: '2026-12-20T09:00:00Z',
    externalId: '17951738802368459',
  });
  const post = await (await fetch(`${base}/api/app-posts/ig-programmato/cancel`, {
    method: 'POST', headers: app, body: '{}',
  })).json();
  assert.equal(post.status, 'cancellation_requested');
  assert.ok(post.cancellationRequestedAt);
  assert.equal(post.cancelledAt, null);
});

test('token app non può scrivere né usare MCP, anonimo non cancella', async () => {
  const createRes = await fetch(`${base}/api/posts`, {
    method: 'POST', headers: app, body: JSON.stringify({ title: 'No' }),
  });
  assert.equal(createRes.status, 403);
  const patchRes = await fetch(`${base}/api/posts/ig-programmato`, {
    method: 'PATCH', headers: app, body: JSON.stringify({ status: 'scheduled' }),
  });
  assert.equal(patchRes.status, 403);
  const mcpRes = await fetch(`${base}/mcp`, {
    method: 'POST', headers: app,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(mcpRes.status, 403);
  const anon = await fetch(`${base}/api/app-posts/ig-programmato/cancel`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(anon.status, 401);
});

test('Cosmo vede la coda e non riprogramma un cancellato', async () => {
  const rpc = async (name, args = {}) => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST', headers: writer,
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    return res.json();
  };
  const queue = await rpc('cancellations');
  const q = queue.result.structuredContent;
  assert.equal(q.total, 2);
  assert.equal(q.pendingOnPlatform, 1);

  // Upsert che prova a riprogrammare il cancellato: rifiutato.
  const revive = await rpc('upsert_post', {
    id: 'fb-da-cancellare', title: 'Lezione 8', status: 'scheduled',
    scheduledAt: '2026-12-21T12:00:00Z',
  });
  assert.equal(revive.result.isError, true);
  assert.match(revive.result.content[0].text, /cancellato da Daniele/);

  // Conferma cancellazione piattaforma: cancellation_requested -> cancelled.
  const confirm = await rpc('upsert_post', {
    id: 'ig-programmato', title: 'Vignetta', status: 'cancelled',
  });
  assert.equal(confirm.result.isError, false);
  assert.equal(confirm.result.structuredContent.status, 'cancelled');
  assert.ok(confirm.result.structuredContent.cancelledAt);

  // Ripristino esplicito di Cosmo.
  const restored = await rpc('upsert_post', {
    id: 'fb-da-cancellare', title: 'Lezione 8', restore: true,
  });
  assert.equal(restored.result.structuredContent.status, 'scheduled');
  assert.equal(restored.result.structuredContent.cancelledAt, null);
});

test('app: ripristina un cancellato per sbaglio', async () => {
  await create({
    id: 'threads-1', title: 'Euro', channel: 'threads', status: 'draft',
    scheduledAt: '2026-12-19T20:00:00Z',
  });
  await fetch(`${base}/api/app-posts/threads-1/cancel`, {
    method: 'POST', headers: app, body: '{}',
  });
  const post = await (await fetch(`${base}/api/app-posts/threads-1/restore`, {
    method: 'POST', headers: app, body: '{}',
  })).json();
  assert.equal(post.status, 'draft');
  assert.equal(post.cancelledAt, null);
});
