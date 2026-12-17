// Store persistente su Vercel Blob PRIVATO (gratuito nel piano Hobby):
// documento unico agenda/posts.json + audit agenda/audit.jsonl.
// - access: 'private' sempre: nessun URL pubblico, serve il token Blob.
// - get con useCache: false: si legge sempre l'ultima versione (niente CDN).
// - put con allowOverwrite + cacheControlMaxAge minimo (60s, il minimo
//   accettato dall'SDK; le letture bypassano comunque la cache).
// - Concorrenza ottimistica: put con ifMatch=<etag letto>; se un'altra
//   istanza ha scritto nel frattempo, si ricarica e si riprova (max 3).
//   Resta un modello a singolo scrittore logico: vedi README.
// Il client è iniettabile per i test; di default è @vercel/blob, che legge
// BLOB_READ_WRITE_TOKEN (o OIDC: VERCEL_OIDC_TOKEN + BLOB_STORE_ID) da env.

export const POSTS_PATHNAME = 'agenda/posts.json';
export const AUDIT_PATHNAME = 'agenda/audit.jsonl';
const MAX_AUDIT_LINES = 1000;
const MAX_ATTEMPTS = 3;

export function blobConfiguredFromEnv(env = process.env) {
  return Boolean(
    env.BLOB_READ_WRITE_TOKEN ||
    (env.VERCEL_OIDC_TOKEN && env.BLOB_STORE_ID),
  );
}

const isPreconditionFailed = (err) =>
  err?.name === 'BlobPreconditionFailedError' || err?.status === 412 || err?.statusCode === 412;
const isAlreadyExists = (err) =>
  isPreconditionFailed(err) || /already exists/i.test(String(err?.message ?? ''));

async function streamToText(stream) {
  if (typeof stream === 'string') return stream;
  return new Response(stream).text();
}

export class BlobStore {
  #queue = Promise.resolve();
  #client = null;
  kind = 'blob';

  constructor({
    token = undefined,
    seedPosts = null,
    client = null,
    pathname = POSTS_PATHNAME,
    auditPathname = AUDIT_PATHNAME,
  } = {}) {
    this.token = token; // undefined => l'SDK usa le variabili d'ambiente
    this.seedPosts = seedPosts;
    this.#client = client;
    this.pathname = pathname;
    this.auditPathname = auditPathname;
    this.configured = Boolean(client || token || blobConfiguredFromEnv());
  }

  async #sdk() {
    if (!this.#client) this.#client = await import('@vercel/blob');
    return this.#client;
  }

  #authOptions() {
    return this.token ? { token: this.token } : {};
  }

  #enqueue(fn) {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** Legge un blob privato senza cache. Ritorna { text, etag } o null. */
  async #readText(pathname) {
    const sdk = await this.#sdk();
    const result = await sdk.get(pathname, {
      access: 'private',
      useCache: false,
      ...this.#authOptions(),
    });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return { text: await streamToText(result.stream), etag: result.blob?.etag ?? null };
  }

  async #writeText(pathname, text, contentType, { etag = null, createOnly = false } = {}) {
    const sdk = await this.#sdk();
    return sdk.put(pathname, text, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: !createOnly,
      cacheControlMaxAge: 60, // minimo SDK; le get usano useCache:false
      contentType,
      ...(etag ? { ifMatch: etag } : {}),
      ...this.#authOptions(),
    });
  }

  /**
   * Carica il documento post. Se agenda/posts.json non esiste ancora:
   * verifica con list() e crea il documento dal seed (create-only, così
   * due istanze al primo avvio non si sovrascrivono).
   */
  async #load() {
    const found = await this.#readText(this.pathname);
    if (found) {
      const parsed = JSON.parse(found.text);
      if (!parsed || !Array.isArray(parsed.posts)) {
        throw new Error(`Documento Blob non valido: ${this.pathname}`);
      }
      return { posts: parsed.posts, etag: found.etag };
    }
    const sdk = await this.#sdk();
    const listed = await sdk.list({ prefix: this.pathname, limit: 10, ...this.#authOptions() });
    if (listed.blobs?.some((b) => b.pathname === this.pathname)) {
      // Esiste ma get non l'ha restituito: non sovrascrivere alla cieca.
      throw new Error(`Blob presente ma non leggibile: ${this.pathname}`);
    }
    const posts = this.seedPosts ? structuredClone(this.seedPosts) : [];
    try {
      const created = await this.#writeText(
        this.pathname, JSON.stringify({ posts }, null, 2) + '\n',
        'application/json', { createOnly: true },
      );
      return { posts, etag: created?.etag ?? null };
    } catch (err) {
      if (!isAlreadyExists(err)) throw err;
      return this.#load(); // un'altra istanza ha seminato per prima
    }
  }

  /** Audit JSONL su Blob: read-modify-write con ifMatch, tetto 1000 righe. */
  async #audit(entry) {
    const line = JSON.stringify(entry);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const current = await this.#readText(this.auditPathname);
        const lines = current?.text ? current.text.split('\n').filter(Boolean) : [];
        lines.push(line);
        const text = lines.slice(-MAX_AUDIT_LINES).join('\n') + '\n';
        await this.#writeText(this.auditPathname, text, 'application/x-ndjson', {
          etag: current?.etag ?? null,
          createOnly: !current,
        });
        return;
      } catch (err) {
        if (isAlreadyExists(err) && attempt < MAX_ATTEMPTS) continue;
        // L'audit non deve far fallire una scrittura già riuscita.
        console.error('[agenda] audit Blob non scritto:', err?.name ?? 'errore');
        return;
      }
    }
  }

  /** Legge una copia profonda dei post (sempre fresca da Blob). */
  list() {
    return this.#enqueue(async () => structuredClone((await this.#load()).posts));
  }

  /**
   * Mutazione con retry su conflitto ETag: ricarica e riapplica il mutator
   * sui dati freschi, così una scrittura concorrente non viene persa.
   * Il mutator deve essere puro rispetto all'array ricevuto (lo è: posts.js).
   */
  mutate(mutator) {
    return this.#enqueue(async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const { posts, etag } = await this.#load();
        const outcome = mutator(posts); // se lancia: niente scritto
        try {
          await this.#writeText(
            this.pathname, JSON.stringify({ posts }, null, 2) + '\n',
            'application/json', { etag },
          );
        } catch (err) {
          if (isPreconditionFailed(err) && attempt < MAX_ATTEMPTS) continue;
          throw err;
        }
        if (outcome?.audit) {
          await this.#audit({ ts: new Date().toISOString(), ...outcome.audit });
        }
        return structuredClone(outcome?.result);
      }
      throw new Error('Scrittura Blob in conflitto dopo più tentativi.');
    });
  }
}
