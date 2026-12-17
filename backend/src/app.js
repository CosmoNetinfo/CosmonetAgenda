// CosmonetAgenda backend: REST /api/posts + MCP JSON-RPC /mcp.
// Zero dipendenze, Node >= 20. Auth: Bearer token SOLO da variabile
// d'ambiente AGENDA_TOKEN (mai hardcoded, mai loggato).
// Nessun token Facebook qui dentro: l'agenda non pubblica nulla da sola.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { JsonStore } from './store.js';
import {
  HttpError, CHANNELS, STATUSES,
  createPost, patchPost, upsertPost, filterPosts, computeStats,
} from './posts.js';

const MAX_BODY_BYTES = 64 * 1024;
const MCP_PROTOCOL = '2024-11-05';

function defaultDataFile() {
  if (process.env.AGENDA_DATA_FILE) return resolve(process.env.AGENDA_DATA_FILE);
  // Su Vercel il filesystem è effimero: /tmp è l'unico posto scrivibile.
  if (process.env.VERCEL) return '/tmp/cosmonet-agenda-posts.json';
  return resolve('data/posts.json');
}
function defaultAuditFile() {
  if (process.env.AGENDA_AUDIT_FILE) return resolve(process.env.AGENDA_AUDIT_FILE);
  if (process.env.VERCEL) return '/tmp/cosmonet-agenda-audit.log';
  return resolve('data/audit.log');
}

function isAuthorized(req, expectedToken) {
  const header = req.headers.authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const given = Buffer.from(match[1].trim());
  const expected = Buffer.from(expectedToken);
  // Confronto a tempo costante; lunghezze diverse => non autorizzato.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'",
    // Nessun header CORS: di default nessun sito esterno può chiamare l'API.
  });
  res.end(body);
}

const sendError = (res, err) => {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  const message = err instanceof HttpError ? err.message : 'Errore interno del server.';
  if (!(err instanceof HttpError)) console.error('[agenda] errore interno:', err);
  sendJson(res, status, { error: { code, message } });
};

async function readJsonBody(req) {
  const type = req.headers['content-type'] ?? '';
  if (!/^application\/json\b/i.test(type)) {
    throw new HttpError(415, 'unsupported_media_type', 'Content-Type deve essere application/json.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'payload_too_large', `Corpo oltre ${MAX_BODY_BYTES} byte.`);
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid_json', 'JSON non valido.');
  }
}

// ---------- MCP (JSON-RPC 2.0 su POST /mcp, stessa auth Bearer) ----------

const POST_PROPERTIES = {
  id: { type: 'string', description: 'Id del post (opzionale in creazione; se esiste, upsert aggiorna).' },
  title: { type: 'string', maxLength: 200 },
  body: { type: 'string', maxLength: 10_000, description: 'Testo del post.' },
  channel: { type: 'string', enum: CHANNELS },
  status: { type: 'string', enum: STATUSES },
  scheduledAt: { type: ['string', 'null'], description: 'Data/ora ISO 8601 o null.' },
  tags: { type: 'array', items: { type: 'string' }, maxItems: 20 },
  url: { type: ['string', 'null'], description: 'Link http(s) collegato, o null.' },
  notes: { type: 'string', maxLength: 2_000 },
};

const TOOLS = [
  {
    name: 'list_posts',
    description: 'Elenca i post dell\'agenda Cosmonet, con filtri opzionali.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: STATUSES },
        channel: { type: 'string', enum: CHANNELS },
        q: { type: 'string', description: 'Ricerca libera in titolo, testo, note e tag.' },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
        offset: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_post',
    description: 'Crea un post dell\'agenda o aggiorna quello con lo stesso id. Non pubblica nulla sui social.',
    inputSchema: {
      type: 'object',
      properties: POST_PROPERTIES,
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'stats',
    description: 'Statistiche agenda: totale, conteggi per stato e canale, prossimo post programmato.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

async function callTool(store, name, args = {}) {
  switch (name) {
    case 'list_posts': {
      const posts = await store.list();
      return filterPosts(posts, args);
    }
    case 'upsert_post':
      return store.mutate((posts) => upsertPost(posts, args, 'mcp'));
    case 'stats':
      return computeStats(await store.list());
    default:
      return null; // tool sconosciuto
  }
}

async function handleMcp(req, res, store) {
  let rpc;
  try {
    rpc = await readJsonBody(req);
  } catch (err) {
    const code = err.code === 'invalid_json' ? -32700 : -32600;
    return sendJson(res, 200, { jsonrpc: '2.0', id: null, error: { code, message: err.message } });
  }
  const { id, method, params } = rpc ?? {};
  const reply = (result) => sendJson(res, 200, { jsonrpc: '2.0', id: id ?? null, result });
  const fail = (code, message) =>
    sendJson(res, 200, { jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  if (rpc?.jsonrpc !== '2.0' || typeof method !== 'string') {
    return fail(-32600, 'Richiesta JSON-RPC 2.0 non valida.');
  }
  if (method.startsWith('notifications/')) {
    res.writeHead(202, { 'cache-control': 'no-store' });
    return res.end();
  }
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params?.protocolVersion ?? MCP_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'cosmonet-agenda', version: '1.0.0' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params?.name;
      if (!TOOLS.some((t) => t.name === name)) {
        return fail(-32602, `Tool sconosciuto: ${name}`);
      }
      try {
        const result = await callTool(store, name, params?.arguments ?? {});
        return reply({
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
          isError: false,
        });
      } catch (err) {
        // Errori di validazione: risultato tool con isError, non crash JSON-RPC.
        const message = err instanceof HttpError ? err.message : 'Errore interno.';
        if (!(err instanceof HttpError)) console.error('[agenda] errore tool MCP:', err);
        return reply({ content: [{ type: 'text', text: message }], isError: true });
      }
    }
    default:
      return fail(-32601, `Metodo non trovato: ${method}`);
  }
}

// ---------- HTTP ----------

/**
 * Crea l'handler HTTP. Opzioni (usate dai test):
 * { token, dataFile, auditFile } — in produzione arrivano dall'ambiente.
 */
export function createHandler(options = {}) {
  const token = options.token ?? process.env.AGENDA_TOKEN ?? '';
  const store = new JsonStore(
    options.dataFile ?? defaultDataFile(),
    options.auditFile ?? defaultAuditFile(),
  );

  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname.replace(/\/+$/, '') || '/';

      if (path === '/healthz') {
        if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Solo GET.');
        return sendJson(res, 200, { ok: true, service: 'cosmonet-agenda' });
      }

      const isApi = path === '/api/posts' || path.startsWith('/api/posts/');
      if (!isApi && path !== '/mcp') {
        throw new HttpError(404, 'not_found', 'Endpoint non trovato.');
      }
      if (!token || token.length < 16) {
        // Fail-closed: senza AGENDA_TOKEN (min. 16 caratteri) niente API.
        throw new HttpError(500, 'server_misconfigured',
          'AGENDA_TOKEN non impostata sul server (minimo 16 caratteri).');
      }
      if (!isAuthorized(req, token)) {
        res.setHeader('www-authenticate', 'Bearer');
        throw new HttpError(401, 'unauthorized', 'Token Bearer mancante o non valido.');
      }

      if (path === '/mcp') {
        if (req.method !== 'POST') {
          throw new HttpError(405, 'method_not_allowed', 'MCP: usare POST /mcp (JSON-RPC).');
        }
        return await handleMcp(req, res, store);
      }

      const idMatch = /^\/api\/posts\/(.+)$/.exec(path);
      const postId = idMatch ? decodeURIComponent(idMatch[1]) : null;
      if (postId && postId.includes('/')) {
        throw new HttpError(404, 'not_found', 'Endpoint non trovato.');
      }

      if (req.method === 'GET' && !postId) {
        const posts = await store.list();
        return sendJson(res, 200, filterPosts(posts, {
          status: url.searchParams.get('status') ?? undefined,
          channel: url.searchParams.get('channel') ?? undefined,
          q: url.searchParams.get('q') ?? undefined,
          limit: url.searchParams.get('limit') ?? undefined,
          offset: url.searchParams.get('offset') ?? undefined,
        }));
      }
      if (req.method === 'GET' && postId) {
        const post = (await store.list()).find((p) => p.id === postId);
        if (!post) throw new HttpError(404, 'not_found', `Post non trovato: ${postId}`);
        return sendJson(res, 200, post);
      }
      if (req.method === 'POST' && !postId) {
        const input = await readJsonBody(req);
        const post = await store.mutate((posts) => createPost(posts, input, 'rest'));
        return sendJson(res, 201, post);
      }
      if (req.method === 'PATCH') {
        const input = await readJsonBody(req);
        const id = postId ?? input?.id;
        if (!id) throw new HttpError(400, 'validation_error', 'PATCH: id nel percorso (/api/posts/:id) o nel corpo.');
        const post = await store.mutate((posts) => patchPost(posts, id, input, 'rest'));
        return sendJson(res, 200, post);
      }
      throw new HttpError(405, 'method_not_allowed', `Metodo ${req.method} non consentito qui.`);
    } catch (err) {
      if (!res.headersSent) sendError(res, err);
      else res.end();
    }
  };
}

export function createApp(options = {}) {
  return createServer(createHandler(options));
}
