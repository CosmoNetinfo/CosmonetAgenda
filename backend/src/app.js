// CosmonetAgenda backend: REST /api/posts + /api/app-posts + MCP /mcp.
// Storage: Vercel Blob privato (persistente) se configurato, altrimenti
// file JSON locale (sviluppo/test). Auth separata, solo da ambiente:
// AGENDA_TOKEN = scrittura + MCP (Cosmo). AGENDA_READ_TOKEN = token
// dell'app di Daniele: lettura GET + SOLO cancellazione/ripristino di un
// post dall'app (niente creazione/modifica). Mai hardcoded, mai loggati.
// Nessun token Facebook qui dentro: la cancellazione sulla piattaforma
// la fa Cosmo con i suoi collegamenti, non questo backend.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { JsonStore } from './store.js';
import { BlobStore, blobConfiguredFromEnv } from './blob-store.js';
import { loadSeedPosts } from './seed.js';
import { PREVIEW_IMAGES as PREVIEW_IMAGES_BASE } from './preview-images.js';
import { PREVIEW_IMAGES_EXTRA } from './preview-images-extra.js';
import { PREVIEW_IMAGES_LEZIONE8 } from './preview-images-lezione8.js';
import { PREVIEW_IMAGES_LEZIONE9 } from './preview-images-lezione9.js';
import { PREVIEW_IMAGES_WIFI } from './preview-images-wifi.js';
import { PREVIEW_IMAGES_VIGNETTE } from './preview-images-vignette.js';
import { PREVIEW_IMAGES_JINGLE } from './preview-images-jingle.js';
import { PREVIEW_IMAGES_GLIMMER } from './preview-images-glimmer.js';
import { PREVIEW_IMAGES_EUDI } from './preview-images-eudi.js';
import { PREVIEW_IMAGES_MUSE_INVITO } from './preview-images-muse-invito.js';
import { PREVIEW_IMAGES_ANDROIDBOX } from './preview-images-androidbox.js';
import { PREVIEW_IMAGES_GEMINI_HELIUM } from './preview-images-gemini-helium.js';
import { PREVIEW_IMAGES_INDICE } from './preview-images-indice.js';
import { PREVIEW_IMAGES_VIGNETTA18 } from './preview-images-vignetta18.js';
import { PREVIEW_IMAGES_TG_COSMONET } from './preview-images-tg-cosmonet.js';
import { PREVIEW_IMAGES_GITHUB } from './preview-images-github.js';
import { PREVIEW_IMAGES_MICIOTTO } from './preview-images-miciotto.js';
import { PREVIEW_IMAGES_COMMUNITY_MUSE } from './preview-images-community-muse.js';
import { PREVIEW_IMAGES_MUSE_NETWORK } from './preview-images-muse-network.js';
import { PREVIEW_IMAGES_GUIDA_AGENTI_AI } from './preview-images-guida-agenti-ai.js';
import { PREVIEW_IMAGES_LEZIONE12 } from './preview-images-lezione12.js';
import { PREVIEW_IMAGES_GUIDA_AI_PAGINA } from './preview-images-guida-ai-pagina.js';
import { PREVIEW_IMAGES_REGALI_TECH_NATALE } from './preview-images-regali-tech-natale.js';
import { PREVIEW_IMAGES_NOTIZIE_23_12 } from './preview-images-notizie-23-12.js';
import { PREVIEW_IMAGES_SONDAGGIO_QUALE_AI } from './preview-images-sondaggio-quale-ai.js';
import { PREVIEW_IMAGES_SONDAGGI_SERIE } from './preview-images-sondaggi-serie.js';
import { PREVIEW_IMAGES_OSS_SCANNER } from './preview-images-oss-scanner.js';
import { PREVIEW_IMAGES_VIGNETTA22 } from './preview-images-vignetta22.js';
import { PREVIEW_IMAGES_THREADS_GUIDA } from './preview-images-threads-guida.js';
import { PREVIEW_IMAGES_PICCOLI_COSMONAUTI_MISSIONE2 } from './preview-images-piccoli-cosmonauti-missione2.js';
import { PREVIEW_IMAGES_MUSE_MAIL } from './preview-images-muse-mail.js';
import { PREVIEW_IMAGES_AUGURI_VIGILIA } from './preview-images-auguri-vigilia.js';
import { PREVIEW_IMAGES_PLANNER } from './preview-images-planner.js';
import { PREVIEW_IMAGES_VIGNETTA23 } from './preview-images-vignetta23.js';
import { PREVIEW_IMAGES_SAKANA } from './preview-images-sakana.js';
import { PREVIEW_IMAGES_MOTIONPROMPT } from './preview-images-motionprompt.js';
import { PREVIEW_IMAGES_VIGNETTA24 } from './preview-images-vignetta24.js';
import { PREVIEW_IMAGES_COSMO_NATALE } from './preview-images-cosmo-natale.js';
import { PREVIEW_IMAGES_TG_26_12_2026 } from './preview-images-tg-26-12-2026.js';
import { PREVIEW_IMAGES_DONAZIONI_NATALE } from './preview-images-donazioni-natale.js';
import { PREVIEW_IMAGES_DISPENSE } from './preview-images-dispense.js';
import { PREVIEW_IMAGES_DISPENSE45 } from './preview-images-dispense45.js';
import { PREVIEW_IMAGES_DISPENSE48 } from './preview-images-dispense48.js';
import { PREVIEW_IMAGES_VIGNETTA26 } from './preview-images-vignetta26.js';
import { PREVIEW_IMAGES_COSMONET_ANIME } from './preview-images-cosmonet-anime.js';
import { PREVIEW_IMAGES_SLOT_28_12 } from './preview-images-slot-28-12.js';
import { PREVIEW_IMAGES_FIGCRAFT } from './preview-images-figcraft.js';
import { PREVIEW_IMAGES_VIGNETTA27 } from './preview-images-vignetta27.js';
import { PREVIEW_IMAGES_FIGCRAFT_PROFILO } from './preview-images-figcraft-profilo.js';
import { PREVIEW_IMAGES_DISPENSE49 } from './preview-images-dispense49.js';
import { PREVIEW_IMAGES_CARBURANTE_FUMETTI } from './preview-images-carburante-fumetti.js';
import { PREVIEW_IMAGES_NUOVO_COSMO } from './preview-images-nuovo-cosmo.js';
import { PREVIEW_IMAGES_SPESAFACILE_PROFILO } from './preview-images-spesafacile-profilo.js';
import { PREVIEW_IMAGES_CODICE_OOIGTE } from './preview-images-codice-ooigte.js';
import { PREVIEW_IMAGES_LINUX_CHIAVETTA } from './preview-images-linux-chiavetta.js';
import { PREVIEW_IMAGES_MINI_ARTICOLI_28_12 } from './preview-images-mini-articoli-28-12.js';
import { PREVIEW_IMAGES_RESTO_QUI_PER_NOI } from './preview-images-resto-qui-per-noi.js';
import { PREVIEW_IMAGES_CODEX_IPHONE } from './preview-images-codex-iphone.js';
import { PREVIEW_IMAGES_TG_SETTIMANA_29_12 } from './preview-images-tg-settimana-29-12.js';
import { PREVIEW_IMAGES_VIGNETTA28_29 } from './preview-images-vignetta28-29.js';
import { PREVIEW_IMAGES_MINI_ARTICOLI_30_12 } from './preview-images-mini-articoli-30-12.js';
import { PREVIEW_IMAGES_COSMORGANIZER_30_12 } from './preview-images-cosmorganizer-30-12.js';
import { PREVIEW_IMAGES_LALLO } from './preview-images-lallo.js';
import { PREVIEW_IMAGES_POST_500_ISCRITTI } from './preview-images-post-500-iscritti.js';
import { PREVIEW_IMAGES_PICCOLI_COSMONAUTI_MISSIONE3 } from './preview-images-piccoli-cosmonauti-missione3.js';
import { PREVIEW_IMAGES_DISPENSE_PRIME5 } from './preview-images-dispense-prime5.js';
import { PREVIEW_IMAGES_DISPENSE_50_53 } from './preview-images-dispense-50-53.js';
import { PREVIEW_IMAGES_GEMINI_CODICE_RUBATO } from './preview-images-gemini-codice-rubato.js';
import { PREVIEW_IMAGES_VIGNETTA30 } from './preview-images-vignetta30.js';
import { PREVIEW_IMAGES_FINE_ANNO_2026 } from './preview-images-fine-anno-2026.js';
import { PREVIEW_IMAGES_STAGIONE2_LEZIONE1 } from './preview-images-stagione2-lezione1.js';
import { PREVIEW_IMAGES_TG_2_GENNAIO_2027 } from './preview-images-tg-2-gennaio-2027.js';
import { PREVIEW_IMAGES_ANNUNCIO_BEFANA } from './preview-images-annuncio-befana.js';
import { PREVIEW_IMAGES_VIGNETTA31 } from './preview-images-vignetta31.js';
import { PREVIEW_IMAGES_CORSO_MICROSOFT } from './preview-images-corso-microsoft.js';
import { PREVIEW_IMAGES_MUSE_ITALIA_COSMO } from './preview-images-muse-italia-cosmo.js';
import { PREVIEW_IMAGES_SONDAGGI_EPICI } from './preview-images-sondaggi-epici.js';
import { PREVIEW_IMAGES_RUBRICHE_CORSI } from './preview-images-rubriche-corsi.js';
import { PREVIEW_IMAGES_APPROVAZIONI_02_01 } from './preview-images-approvazioni-02-01.js';
import { PREVIEW_IMAGES_VIGNETTA32 } from './preview-images-vignetta32.js';

const PREVIEW_IMAGES = { ...PREVIEW_IMAGES_BASE, ...PREVIEW_IMAGES_EXTRA, ...PREVIEW_IMAGES_LEZIONE8, ...PREVIEW_IMAGES_LEZIONE9, ...PREVIEW_IMAGES_WIFI, ...PREVIEW_IMAGES_VIGNETTE, ...PREVIEW_IMAGES_JINGLE, ...PREVIEW_IMAGES_GLIMMER, ...PREVIEW_IMAGES_EUDI, ...PREVIEW_IMAGES_MUSE_INVITO, ...PREVIEW_IMAGES_ANDROIDBOX, ...PREVIEW_IMAGES_GEMINI_HELIUM , ...PREVIEW_IMAGES_INDICE, ...PREVIEW_IMAGES_VIGNETTA18, ...PREVIEW_IMAGES_TG_COSMONET, ...PREVIEW_IMAGES_GITHUB, ...PREVIEW_IMAGES_MICIOTTO, ...PREVIEW_IMAGES_COMMUNITY_MUSE, ...PREVIEW_IMAGES_MUSE_NETWORK, ...PREVIEW_IMAGES_GUIDA_AGENTI_AI, ...PREVIEW_IMAGES_LEZIONE12, ...PREVIEW_IMAGES_GUIDA_AI_PAGINA, ...PREVIEW_IMAGES_REGALI_TECH_NATALE, ...PREVIEW_IMAGES_NOTIZIE_23_12, ...PREVIEW_IMAGES_SONDAGGIO_QUALE_AI, ...PREVIEW_IMAGES_SONDAGGI_SERIE, ...PREVIEW_IMAGES_OSS_SCANNER, ...PREVIEW_IMAGES_VIGNETTA22, ...PREVIEW_IMAGES_THREADS_GUIDA, ...PREVIEW_IMAGES_PICCOLI_COSMONAUTI_MISSIONE2, ...PREVIEW_IMAGES_MUSE_MAIL, ...PREVIEW_IMAGES_AUGURI_VIGILIA,
  ...PREVIEW_IMAGES_PLANNER, ...PREVIEW_IMAGES_VIGNETTA23, ...PREVIEW_IMAGES_SAKANA, ...PREVIEW_IMAGES_MOTIONPROMPT, ...PREVIEW_IMAGES_VIGNETTA24, ...PREVIEW_IMAGES_COSMO_NATALE, ...PREVIEW_IMAGES_TG_26_12_2026, ...PREVIEW_IMAGES_DONAZIONI_NATALE, ...PREVIEW_IMAGES_DISPENSE, ...PREVIEW_IMAGES_DISPENSE45, ...PREVIEW_IMAGES_DISPENSE48, ...PREVIEW_IMAGES_VIGNETTA26, ...PREVIEW_IMAGES_COSMONET_ANIME, ...PREVIEW_IMAGES_SLOT_28_12, ...PREVIEW_IMAGES_FIGCRAFT, ...PREVIEW_IMAGES_VIGNETTA27, ...PREVIEW_IMAGES_FIGCRAFT_PROFILO, ...PREVIEW_IMAGES_DISPENSE49, ...PREVIEW_IMAGES_CARBURANTE_FUMETTI, ...PREVIEW_IMAGES_SPESAFACILE_PROFILO, ...PREVIEW_IMAGES_NUOVO_COSMO, ...PREVIEW_IMAGES_CODICE_OOIGTE, ...PREVIEW_IMAGES_LINUX_CHIAVETTA, ...PREVIEW_IMAGES_MINI_ARTICOLI_28_12, ...PREVIEW_IMAGES_RESTO_QUI_PER_NOI, ...PREVIEW_IMAGES_CODEX_IPHONE, ...PREVIEW_IMAGES_TG_SETTIMANA_29_12, ...PREVIEW_IMAGES_VIGNETTA28_29, ...PREVIEW_IMAGES_MINI_ARTICOLI_30_12, ...PREVIEW_IMAGES_COSMORGANIZER_30_12, ...PREVIEW_IMAGES_LALLO, ...PREVIEW_IMAGES_POST_500_ISCRITTI, ...PREVIEW_IMAGES_PICCOLI_COSMONAUTI_MISSIONE3, ...PREVIEW_IMAGES_DISPENSE_PRIME5, ...PREVIEW_IMAGES_DISPENSE_50_53, ...PREVIEW_IMAGES_GEMINI_CODICE_RUBATO, ...PREVIEW_IMAGES_VIGNETTA30, ...PREVIEW_IMAGES_FINE_ANNO_2026, ...PREVIEW_IMAGES_STAGIONE2_LEZIONE1, ...PREVIEW_IMAGES_TG_2_GENNAIO_2027, ...PREVIEW_IMAGES_ANNUNCIO_BEFANA, ...PREVIEW_IMAGES_VIGNETTA31, ...PREVIEW_IMAGES_CORSO_MICROSOFT, ...PREVIEW_IMAGES_MUSE_ITALIA_COSMO, ...PREVIEW_IMAGES_SONDAGGI_EPICI, ...PREVIEW_IMAGES_RUBRICHE_CORSI, ...PREVIEW_IMAGES_APPROVAZIONI_02_01, ...PREVIEW_IMAGES_VIGNETTA32 };
import {
  HttpError, CHANNELS, STATUSES,
  createPost, patchPost, upsertPost, filterPosts, computeStats, toAppPosts,
  cancelPost, restorePost, listCancellations,
} from './posts.js';

const MAX_BODY_BYTES = 256 * 1024; // testi lunghi dei post
const MCP_PROTOCOL = '2024-11-05';

function defaultDataFile() {
  if (process.env.AGENDA_DATA_FILE) return resolve(process.env.AGENDA_DATA_FILE);
  return resolve('data/posts.json');
}
function defaultAuditFile() {
  if (process.env.AGENDA_AUDIT_FILE) return resolve(process.env.AGENDA_AUDIT_FILE);
  return resolve('data/audit.log');
}

/**
 * Scelta storage: Blob privato se BLOB_READ_WRITE_TOKEN (o OIDC) è presente
 * o AGENDA_STORAGE=blob; altrimenti file locale. Il seed degli 82 post
 * entra solo con storage "di produzione" (nessun file di test iniettato).
 */
function defaultStore(options) {
  // Un dataFile esplicito (test/sviluppo) vince sempre su Blob da ambiente.
  const forceFile = options.storage === 'file' || process.env.AGENDA_STORAGE === 'file'
    || (options.dataFile && options.storage !== 'blob' && !options.blobClient);
  const wantBlob = !forceFile && (options.storage === 'blob'
    || process.env.AGENDA_STORAGE === 'blob'
    || options.blobClient || options.blobToken || blobConfiguredFromEnv());
  const seedPosts = options.seedPosts
    ?? (options.seed === false || (!wantBlob && options.dataFile) ? null : loadSeedPosts());
  if (wantBlob) {
    return new BlobStore({
      token: options.blobToken ?? process.env.BLOB_READ_WRITE_TOKEN ?? undefined,
      client: options.blobClient ?? null,
      seedPosts,
    });
  }
  return new JsonStore(
    options.dataFile ?? defaultDataFile(),
    options.auditFile ?? defaultAuditFile(),
    { seedPosts },
  );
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
  body: { type: 'string', maxLength: 100_000, description: 'Testo del post.' },
  channel: { type: 'string', enum: CHANNELS },
  status: { type: 'string', enum: STATUSES },
  scheduledAt: { type: ['string', 'null'], description: 'Data/ora ISO 8601 o null.' },
  tags: { type: 'array', items: { type: 'string' }, maxItems: 20 },
  url: { type: ['string', 'null'], description: 'Link http(s) collegato, o null.' },
  notes: { type: 'string', maxLength: 2_000 },
  rubrica: { type: 'string', maxLength: 100 },
  imageName: { type: 'string', maxLength: 255, description: 'Solo nome file immagine, senza percorsi.' },
  imageUrl: { type: ['string', 'null'], description: 'URL https dell\'immagine, o null.' },
  externalId: { type: ['string', 'null'], description: 'Id esterno (es. Facebook), o null.' },
  restore: { type: 'boolean', description: 'Solo per ripristinare esplicitamente un post cancellato da Daniele dall\'app. Senza restore:true, upsert su un post cancelled/cancellation_requested viene rifiutato.' },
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
    description: 'Crea un post dell\'agenda o aggiorna quello con lo stesso id. Non pubblica nulla sui social. Se il post è stato cancellato da Daniele dall\'app (cancelled/cancellation_requested) non riprogrammarlo: viene rifiutato senza restore:true esplicito.',
    inputSchema: {
      type: 'object',
      properties: POST_PROPERTIES,
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'cancellations',
    description: 'Coda cancellazioni chieste da Daniele dall\'app. CONTROLLALA prima di pubblicare/programmare: cancelled = non pubblicare; cancellation_requested = già sulla piattaforma, cancellalo anche lì e poi conferma con upsert status=cancelled.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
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
    case 'cancellations':
      return listCancellations(await store.list());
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
 * { token, readToken, dataFile, auditFile, store, storage, blobClient,
 *   blobToken, seedPosts, seed } — in produzione arrivano dall'ambiente.
 */
export function createHandler(options = {}) {
  const token = options.token ?? process.env.AGENDA_TOKEN ?? '';
  const readToken = options.readToken ?? process.env.AGENDA_READ_TOKEN ?? '';
  const writeConfigured = token.length >= 16;
  const readConfigured = readToken.length >= 16;
  const store = options.store ?? defaultStore(options);

  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname.replace(/\/+$/, '') || '/';

      // Anteprime post: l'app scarica imageUrl senza header di auth, quindi
      // questa rotta e' pubblica ma serve solo le immagini in PREVIEW_IMAGES
      // (anteprime dei post, nessun dato agenda). Nome validato, niente percorsi.
      const imageMatch = /^\/api\/image\/([A-Za-z0-9._-]+\.jpg)$/.exec(path);
      if (imageMatch) {
        if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Solo GET.');
        const b64 = PREVIEW_IMAGES[imageMatch[1]];
        if (!b64) throw new HttpError(404, 'not_found', 'Immagine non trovata.');
        const body = Buffer.from(b64, 'base64');
        res.writeHead(200, {
          'content-type': 'image/jpeg',
          'content-length': body.length,
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
        });
        return res.end(body);
      }

      if (path === '/healthz') {
        if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Solo GET.');
        // Solo booleani e tipo storage: nessun segreto, nessuna chiamata a Blob.
        return sendJson(res, 200, {
          ok: true,
          service: 'cosmonet-agenda',
          storage: store.kind,
          configured: Boolean(store.configured),
          storageConfigured: Boolean(store.configured),
          writeConfigured,
          readConfigured,
        });
      }

      const isPosts = path === '/api/posts' || path.startsWith('/api/posts/');
      const isAppPosts = path === '/api/app-posts' || path.startsWith('/api/app-posts/');
      // Unica scrittura concessa al token dell'app: cancellare/ripristinare
      // un singolo post. Niente creazione, modifica o MCP con quel token.
      const appActionMatch = /^\/api\/app-posts\/([^/]+)\/(cancel|restore)$/.exec(path);
      const isAppAction = req.method === 'POST' && Boolean(appActionMatch);
      if (!isPosts && !isAppPosts && path !== '/mcp') {
        throw new HttpError(404, 'not_found', 'Endpoint non trovato.');
      }
      const isRead = req.method === 'GET' && (isPosts || isAppPosts);
      const isAppAllowed = isRead || isAppAction;
      // Fail-closed: scrittura/MCP esigono AGENDA_TOKEN; la lettura accetta
      // anche AGENDA_READ_TOKEN (se configurata), mai il contrario.
      if (!writeConfigured && !(isAppAllowed && readConfigured)) {
        throw new HttpError(500, 'server_misconfigured',
          'AGENDA_TOKEN non impostata sul server (minimo 16 caratteri).');
      }
      if (store.kind === 'blob' && !store.configured) {
        throw new HttpError(500, 'server_misconfigured',
          'Storage Blob richiesto ma non configurato (BLOB_READ_WRITE_TOKEN o OIDC).');
      }
      const isWriter = writeConfigured && isAuthorized(req, token);
      const isReader = readConfigured && isAuthorized(req, readToken);
      if (!isWriter && !(isAppAllowed && isReader)) {
        if (isReader) {
          // Token dell'app fuori dal suo perimetro: 403, non 401.
          throw new HttpError(403, 'forbidden',
            'Questo token è dell\'app: può leggere e cancellare/ripristinare un post, non scrivere o usare MCP.');
        }
        res.setHeader('www-authenticate', 'Bearer');
        throw new HttpError(401, 'unauthorized', 'Token Bearer mancante o non valido.');
      }

      if (path === '/mcp') {
        if (req.method !== 'POST') {
          throw new HttpError(405, 'method_not_allowed', 'MCP: usare POST /mcp (JSON-RPC).');
        }
        return await handleMcp(req, res, store);
      }

      if (isAppPosts) {
        if (req.method === 'GET' && path === '/api/app-posts') {
          return sendJson(res, 200, toAppPosts(await store.list()));
        }
        if (isAppAction) {
          // Corpo vuoto o {}: nessuna opzione, la decisione è solo l'id.
          await readJsonBody(req).catch((err) => {
            if (err.code !== 'unsupported_media_type') throw err;
          });
          const id = decodeURIComponent(appActionMatch[1]);
          const action = appActionMatch[2];
          const post = await store.mutate((posts) =>
            action === 'cancel' ? cancelPost(posts, id, 'app') : restorePost(posts, id, 'app'));
          return sendJson(res, 200, post);
        }
        throw new HttpError(405, 'method_not_allowed',
          'App: GET /api/app-posts oppure POST /api/app-posts/:id/cancel|restore.');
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
