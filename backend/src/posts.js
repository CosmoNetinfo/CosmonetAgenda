// Validazione e logica dei post dell'agenda Cosmonet.
// Allowlist stretta dei campi: qualsiasi campo extra viene rifiutato.
// In particolare NON si accettano mai token Facebook (o altri segreti):
// questo backend custodisce solo l'agenda, nessuna credenziale social.
import { randomUUID } from 'node:crypto';

export const CHANNELS = [
  'facebook', 'instagram', 'threads', 'telegram', 'whatsapp',
  'x', 'youtube', 'tiktok', 'blog', 'altro',
];
export const STATUSES = [
  'draft', 'scheduled', 'published', 'archived',
  // Cancellato da Daniele dall'app: Cosmo NON deve pubblicarlo/programmarlo.
  'cancelled',
  // Già programmato/pubblicato sulla piattaforma: Daniele ha chiesto la
  // cancellazione, Cosmo deve rimuoverlo anche lì e poi marcarlo cancelled.
  'cancellation_requested',
];
export const CANCELLATION_STATUSES = ['cancelled', 'cancellation_requested'];

const ALLOWED_FIELDS = new Set([
  'id', 'title', 'body', 'channel', 'status', 'scheduledAt', 'tags', 'url', 'notes',
  'rubrica', 'imageName', 'imageUrl', 'externalId',
  // Solo per Cosmo (token scrittura): ripristino esplicito di un post
  // cancellato da Daniele. Senza questo flag un annullamento non si
  // può sovrascrivere per sbaglio con un normale upsert.
  'restore',
]);
const SENSITIVE_KEY = /(token|secret|password|passwd|credential|api[_-]?key|authorization|cookie)/i;

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const bad = (message) => new HttpError(400, 'validation_error', message);

function assertNoSensitiveKeys(value, path = '') {
  if (!value || typeof value !== 'object') return;
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) {
      throw bad(`Campo non consentito: ${path}${key}. I token (Facebook o altri) non vanno mai inviati a questo backend.`);
    }
    assertNoSensitiveKeys(val, `${path}${key}.`);
  }
}

function cleanString(value, field, { required = false, max = 10_000 } = {}) {
  if (value === undefined) {
    if (required) throw bad(`Campo obbligatorio mancante: ${field}`);
    return undefined;
  }
  if (value === null) {
    if (required) throw bad(`Campo obbligatorio mancante: ${field}`);
    return null;
  }
  if (typeof value !== 'string') throw bad(`Il campo ${field} deve essere una stringa.`);
  const trimmed = value.trim();
  if (required && trimmed.length === 0) throw bad(`Il campo ${field} non può essere vuoto.`);
  if (trimmed.length > max) throw bad(`Il campo ${field} supera ${max} caratteri.`);
  return trimmed;
}

/**
 * Valida e normalizza l'input. Con `partial: true` (PATCH/upsert su
 * esistente) tutti i campi sono opzionali; altrimenti `title` è obbligatorio.
 */
export function validatePostInput(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw bad('Il corpo deve essere un oggetto JSON.');
  }
  assertNoSensitiveKeys(input);
  for (const key of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(key)) throw bad(`Campo non consentito: ${key}`);
  }

  const out = {};
  if (input.id !== undefined) {
    const id = cleanString(input.id, 'id', { required: true, max: 128 });
    if (!/^[A-Za-z0-9._-]+$/.test(id)) throw bad('id: solo lettere, numeri, punto, trattino e underscore.');
    out.id = id;
  }
  const title = cleanString(input.title, 'title', { required: !partial, max: 200 });
  if (title !== undefined) out.title = title;

  const body = cleanString(input.body, 'body', { max: 100_000 });
  if (body !== undefined) out.body = body ?? '';
  const notes = cleanString(input.notes, 'notes', { max: 2_000 });
  if (notes !== undefined) out.notes = notes ?? '';

  if (input.channel !== undefined) {
    if (!CHANNELS.includes(input.channel)) {
      throw bad(`channel deve essere uno di: ${CHANNELS.join(', ')}`);
    }
    out.channel = input.channel;
  }
  if (input.status !== undefined) {
    if (!STATUSES.includes(input.status)) {
      throw bad(`status deve essere uno di: ${STATUSES.join(', ')}`);
    }
    out.status = input.status;
  }
  if (input.scheduledAt !== undefined) {
    if (input.scheduledAt === null) {
      out.scheduledAt = null;
    } else {
      const d = new Date(input.scheduledAt);
      if (typeof input.scheduledAt !== 'string' || Number.isNaN(d.getTime())) {
        throw bad('scheduledAt deve essere una data ISO 8601 o null.');
      }
      out.scheduledAt = d.toISOString();
    }
  }
  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags) || input.tags.length > 20) {
      throw bad('tags deve essere un array di massimo 20 stringhe.');
    }
    out.tags = input.tags.map((t) => {
      const tag = cleanString(t, 'tags[]', { required: true, max: 50 });
      return tag;
    });
  }
  if (input.url !== undefined) {
    if (input.url === null || input.url === '') {
      out.url = null;
    } else {
      let parsed;
      try { parsed = new URL(input.url); } catch { throw bad('url non valido.'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw bad('url deve iniziare con http:// o https://');
      }
      out.url = parsed.toString();
    }
  }
  const rubrica = cleanString(input.rubrica, 'rubrica', { max: 100 });
  if (rubrica !== undefined) out.rubrica = rubrica ?? '';
  if (input.imageName !== undefined) {
    const imageName = cleanString(input.imageName, 'imageName', { max: 255 });
    // Solo nome file (come negli asset dell'app), mai percorsi.
    if (imageName && (/[/\\]/.test(imageName) || imageName.includes('..'))) {
      throw bad('imageName deve essere solo un nome file, senza percorsi.');
    }
    out.imageName = imageName ?? '';
  }
  if (input.imageUrl !== undefined) {
    if (input.imageUrl === null || input.imageUrl === '') {
      out.imageUrl = null;
    } else {
      let parsed;
      try { parsed = new URL(input.imageUrl); } catch { throw bad('imageUrl non valido.'); }
      if (parsed.protocol !== 'https:') throw bad('imageUrl deve iniziare con https://');
      out.imageUrl = parsed.toString();
    }
  }
  if (input.externalId !== undefined) {
    const externalId = cleanString(input.externalId, 'externalId', { max: 128 });
    if (externalId && !/^[A-Za-z0-9._-]+$/.test(externalId)) {
      throw bad('externalId: solo lettere, numeri, punto, trattino e underscore.');
    }
    out.externalId = externalId || null;
  }
  if (input.restore !== undefined) {
    if (typeof input.restore !== 'boolean') throw bad('restore deve essere true o false.');
    out.restore = input.restore;
  }
  return out;
}

function withDefaults(fields) {
  const now = new Date().toISOString();
  return {
    id: fields.id ?? randomUUID(),
    title: fields.title,
    body: fields.body ?? '',
    channel: fields.channel ?? 'altro',
    status: fields.status ?? 'draft',
    scheduledAt: fields.scheduledAt ?? null,
    tags: fields.tags ?? [],
    url: fields.url ?? null,
    notes: fields.notes ?? '',
    rubrica: fields.rubrica ?? '',
    imageName: fields.imageName ?? '',
    imageUrl: fields.imageUrl ?? null,
    externalId: fields.externalId ?? null,
    cancelledAt: null,
    cancelledBy: null,
    cancellationRequestedAt: null,
    statusBeforeCancellation: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Crea un post; 409 se l'id esiste già. Ritorna { result, audit }. */
export function createPost(posts, input, via) {
  const fields = validatePostInput(input);
  if (fields.id && posts.some((p) => p.id === fields.id)) {
    throw new HttpError(409, 'conflict', `Esiste già un post con id ${fields.id}. Usa PATCH o upsert_post.`);
  }
  delete fields.restore;
  const post = withDefaults(fields);
  posts.push(post);
  return { result: post, audit: { action: 'post.create', id: post.id, via } };
}

/** Aggiorna parzialmente un post esistente. */
export function patchPost(posts, id, input, via) {
  const post = posts.find((p) => p.id === id);
  if (!post) throw new HttpError(404, 'not_found', `Post non trovato: ${id}`);
  const fields = validatePostInput(input, { partial: true });
  if (fields.id !== undefined && fields.id !== id) {
    throw bad('id non modificabile con PATCH.');
  }
  delete fields.id;
  const restore = fields.restore === true;
  delete fields.restore;
  // Un post cancellato da Daniele dall'app non torna in vita con un
  // normale aggiornamento: serve restore:true esplicito (solo Cosmo,
  // token di scrittura) oppure il pulsante Ripristina nell'app.
  // Fa eccezione la conferma di cancellazione sulla piattaforma:
  // cancellation_requested -> cancelled è il completamento atteso.
  const completingCancellation =
    post.status === 'cancellation_requested' && fields.status === 'cancelled';
  if (CANCELLATION_STATUSES.includes(post.status) && !restore && !completingCancellation) {
    const wantsRevive = fields.status !== undefined && !CANCELLATION_STATUSES.includes(fields.status);
    const wantsReschedule = fields.scheduledAt !== undefined;
    if (wantsRevive || wantsReschedule) {
      throw new HttpError(409, 'cancelled_by_daniele',
        `Post ${id} cancellato da Daniele dall'app (${post.status}): non va pubblicato né riprogrammato. Per ripristinarlo serve restore:true esplicito.`);
    }
  }
  if (restore && CANCELLATION_STATUSES.includes(post.status)) {
    fields.status = fields.status && !CANCELLATION_STATUSES.includes(fields.status)
      ? fields.status
      : (post.statusBeforeCancellation ?? 'draft');
    post.cancelledAt = null;
    post.cancelledBy = null;
    post.cancellationRequestedAt = null;
    post.statusBeforeCancellation = null;
  }
  if (completingCancellation) {
    post.cancelledAt = new Date().toISOString();
    post.cancelledBy = post.cancelledBy ?? 'daniele-app';
  }
  Object.assign(post, fields, { updatedAt: new Date().toISOString() });
  return { result: post, audit: { action: restore ? 'post.restore' : 'post.update', id: post.id, via } };
}

/**
 * Cancellazione chiesta da Daniele dall'app.
 * - Bozza o programmato solo in Agenda (nessun externalId): diventa
 *   subito `cancelled`, Cosmo non deve pubblicarlo/programmarlo.
 * - Già programmato/pubblicato sulla piattaforma (externalId presente):
 *   diventa `cancellation_requested`; l'app non può cancellare da sola
 *   su Facebook/Instagram/Threads, deve farlo Cosmo e poi confermare
 *   con status=cancelled.
 * Idempotente: ripeterla su un post già cancellato non cambia nulla.
 */
export function cancelPost(posts, id, via) {
  const post = posts.find((p) => p.id === id);
  if (!post) throw new HttpError(404, 'not_found', `Post non trovato: ${id}`);
  if (CANCELLATION_STATUSES.includes(post.status)) {
    return { result: post, audit: { action: 'post.cancel.duplicate', id: post.id, via } };
  }
  const now = new Date().toISOString();
  post.statusBeforeCancellation = post.status;
  post.cancelledBy = 'daniele-app';
  if (post.externalId) {
    post.status = 'cancellation_requested';
    post.cancellationRequestedAt = now;
  } else {
    post.status = 'cancelled';
    post.cancelledAt = now;
    post.cancellationRequestedAt = now;
  }
  post.updatedAt = now;
  return {
    result: post,
    audit: {
      action: post.status === 'cancelled' ? 'post.cancel' : 'post.cancellation_requested',
      id: post.id, via, channel: post.channel,
    },
  };
}

/** Ripristino dall'app di un post cancellato per sbaglio. */
export function restorePost(posts, id, via) {
  const post = posts.find((p) => p.id === id);
  if (!post) throw new HttpError(404, 'not_found', `Post non trovato: ${id}`);
  if (!CANCELLATION_STATUSES.includes(post.status)) {
    return { result: post, audit: { action: 'post.restore.duplicate', id: post.id, via } };
  }
  post.status = post.statusBeforeCancellation ?? 'draft';
  post.cancelledAt = null;
  post.cancelledBy = null;
  post.cancellationRequestedAt = null;
  post.statusBeforeCancellation = null;
  post.updatedAt = new Date().toISOString();
  return { result: post, audit: { action: 'post.restore', id: post.id, via } };
}

/** Coda cancellazioni per Cosmo: da rispettare e da completare. */
export function listCancellations(posts) {
  const items = posts
    .filter((p) => CANCELLATION_STATUSES.includes(p.status))
    .sort((a, b) => (b.cancellationRequestedAt ?? b.updatedAt).localeCompare(a.cancellationRequestedAt ?? a.updatedAt));
  return {
    cancellations: items,
    total: items.length,
    pendingOnPlatform: items.filter((p) => p.status === 'cancellation_requested').length,
  };
}

/** Upsert per MCP: crea se l'id manca/non esiste, altrimenti aggiorna. */
export function upsertPost(posts, input, via) {
  if (input?.id && posts.some((p) => p.id === input.id)) {
    return patchPost(posts, input.id, input, via);
  }
  return createPost(posts, input, via);
}

export function filterPosts(posts, { status, channel, q, limit, offset } = {}) {
  let out = [...posts];
  if (status !== undefined) {
    if (!STATUSES.includes(status)) throw bad(`status deve essere uno di: ${STATUSES.join(', ')}`);
    out = out.filter((p) => p.status === status);
  }
  if (channel !== undefined) {
    if (!CHANNELS.includes(channel)) throw bad(`channel deve essere uno di: ${CHANNELS.join(', ')}`);
    out = out.filter((p) => p.channel === channel);
  }
  if (q) {
    const needle = String(q).toLowerCase();
    out = out.filter((p) =>
      [p.title, p.body, p.notes, p.rubrica, p.imageName, p.externalId, ...(p.tags ?? [])].join(' ').toLowerCase().includes(needle));
  }
  // Prima i programmati più vicini, poi i più recenti.
  out.sort((a, b) => {
    const sa = a.scheduledAt ?? '9999-12-31';
    const sb = b.scheduledAt ?? '9999-12-31';
    return sa === sb ? b.updatedAt.localeCompare(a.updatedAt) : sa.localeCompare(sb);
  });
  const total = out.length;
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const off = Math.max(Number(offset) || 0, 0);
  return { posts: out.slice(off, off + lim), total, limit: lim, offset: off };
}

export function computeStats(posts) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const byChannel = {};
  for (const p of posts) {
    byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
    byChannel[p.channel] = (byChannel[p.channel] ?? 0) + 1;
  }
  const now = new Date().toISOString();
  const upcoming = posts
    .filter((p) => p.status === 'scheduled' && p.scheduledAt && p.scheduledAt >= now)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return {
    total: posts.length,
    byStatus,
    byChannel,
    cancellations: {
      cancelled: byStatus.cancelled ?? 0,
      cancellationRequested: byStatus.cancellation_requested ?? 0,
    },
    nextScheduled: upcoming[0]
      ? { id: upcoming[0].id, title: upcoming[0].title, channel: upcoming[0].channel, scheduledAt: upcoming[0].scheduledAt }
      : null,
  };
}

// ---------- Formato app Android (dati.json) ----------

const ROME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit',
});

/** Un post nel formato dell'app: data/ora Europe/Rome, campi stringa. */
export function toAppPost(post) {
  let data = '';
  let ora = '';
  const when = post.scheduledAt ? new Date(post.scheduledAt) : null;
  if (when && !Number.isNaN(when.getTime())) {
    const parts = Object.fromEntries(
      ROME_FORMAT.formatToParts(when).map((p) => [p.type, p.value]),
    );
    data = `${parts.year}-${parts.month}-${parts.day}`;
    ora = `${parts.hour}:${parts.minute}`;
  }
  return {
    data,
    ora,
    rubrica: post.rubrica ?? '',
    // id resta quello esterno (compatibilità); agendaId è l'id vero in
    // Agenda, quello che l'app usa per chiedere la cancellazione.
    id: post.externalId || post.id,
    agendaId: post.id,
    externalId: post.externalId ?? null,
    channel: post.channel ?? 'altro',
    title: post.title ?? '',
    immagine: post.imageName ?? '',
    testo: post.body ?? '',
    imageUrl: post.imageUrl ?? null,
    status: post.status ?? 'draft',
    cancelledAt: post.cancelledAt ?? null,
    cancellationRequestedAt: post.cancellationRequestedAt ?? null,
  };
}

/** Tutti i post in formato app, in ordine cronologico (senza data in fondo). */
export function toAppPosts(posts) {
  const time = (post) => {
    const t = post.scheduledAt ? Date.parse(post.scheduledAt) : NaN;
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
  };
  return [...posts].sort((a, b) => time(a) - time(b)).map(toAppPost);
}
