// Store persistente su Vercel Blob PRIVATO (gratuito nel piano Hobby):
// documento unico agenda/posts.json + audit agenda/audit.jsonl.
// - access: 'private' sempre: nessun URL pubblico, serve il token Blob.
// - get con useCache: false: si legge sempre l'ultima versione (niente CDN).
// - put con allowOverwrite + cacheControlMaxAge minimo (60s, il minimo
//   accettato dall'SDK; le letture bypassano comunque la cache).
// - Concorrenza ottimistica: put con ifMatch=<etag di head()>; se un'altra
//   istanza ha scritto nel frattempo, si ricarica e si riprova (max 3).
//   L'etag dell'header HTTP di get() può avere formato diverso (es. weak
//   W/"...") e far fallire ifMatch: per scrivere si usa quello di head(),
//   come nell'esempio ufficiale Vercel. Resta un modello a singolo
//   scrittore logico: vedi README.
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

// Attenzione: le classi errore di @vercel/blob NON impostano err.name
// (resta "Error") e non portano lo status HTTP: si riconoscono dal nome
// del costruttore e dal messaggio. Senza questo, il retry su conflitto
// ETag non scattava mai e ogni scrittura in conflitto falliva subito.
const isPreconditionFailed = (err) =>
  err?.name === 'BlobPreconditionFailedError' ||
  err?.constructor?.name === 'BlobPreconditionFailedError' ||
  err?.status === 412 || err?.statusCode === 412 ||
  /precondition failed: etag mismatch/i.test(String(err?.message ?? ''));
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

  /**
   * Legge un blob privato senza cache. Ritorna { text, etag } o null.
   * Con etagPerScrittura, l'etag viene da head() (formato canonico API,
   * quello atteso da put ifMatch), non dall'header HTTP di get().
   */
  async #readText(pathname, { etagPerScrittura = false } = {}) {
    const sdk = await this.#sdk();
    const result = await sdk.get(pathname, {
      access: 'private',
      useCache: false,
      ...this.#authOptions(),
    });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    let etag = result.blob?.etag ?? null;
    if (etagPerScrittura && typeof sdk.head === 'function') {
      try {
        const meta = await sdk.head(pathname, { ...this.#authOptions() });
        if (meta?.etag) etag = meta.etag;
      } catch {
        // head non riuscito: si prova con l'etag di get(); il retry su
        // conflitto e il fallback a contenuto invariato coprono il resto.
      }
    }
    return { text: await streamToText(result.stream), etag };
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
  async #load({ etagPerScrittura = false } = {}) {
    const found = await this.#readText(this.pathname, { etagPerScrittura });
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
      let current = null;
      let text = null;
      try {
        current = await this.#readText(this.auditPathname, { etagPerScrittura: true });
        const lines = current?.text ? current.text.split('\n').filter(Boolean) : [];
        lines.push(line);
        text = lines.slice(-MAX_AUDIT_LINES).join('\n') + '\n';
        await this.#writeText(this.auditPathname, text, 'application/x-ndjson', {
          etag: current?.etag ?? null,
          createOnly: !current,
        });
        return;
      } catch (err) {
        if (isAlreadyExists(err) && attempt < MAX_ATTEMPTS) continue;
        // Come per i post: etag non accettato ma contenuto invariato =>
        // scrittura senza ifMatch, così l'audit non si perde.
        if (isPreconditionFailed(err) && current && text) {
          try {
            const fresh = await this.#readText(this.auditPathname, { etagPerScrittura: true });
            if (fresh?.text === current.text) {
              await this.#writeText(this.auditPathname, text, 'application/x-ndjson', {});
              return;
            }
          } catch { /* sotto: log e basta */ }
        }
        // L'audit non deve far fallire una scrittura già riuscita.
        console.error('[agenda] audit Blob non scritto:', err?.constructor?.name ?? err?.name ?? 'errore');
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
        const { posts, etag } = await this.#load({ etagPerScrittura: true });
        const base = structuredClone(posts);
        const outcome = mutator(posts); // se lancia: niente scritto
        try {
          await this.#writeText(
            this.pathname, JSON.stringify({ posts }, null, 2) + '\n',
            'application/json', { etag },
          );
        } catch (err) {
          if (!isPreconditionFailed(err)) throw err;
          if (attempt < MAX_ATTEMPTS) continue;
          // Ultimo tentativo fallito per ETag: se ricaricando il contenuto
          // è identico a quello di partenza, nessuno ha scritto davvero
          // nel frattempo (era solo un etag in formato non accettato):
          // si riapplica il mutator sui dati freschi e si scrive senza
          // ifMatch. Se il contenuto è cambiato, il conflitto è vero.
          const fresh = await this.#load({ etagPerScrittura: true });
          if (JSON.stringify(fresh.posts) !== JSON.stringify(base)) throw err;
          const retryPosts = structuredClone(fresh.posts);
          const retryOutcome = mutator(retryPosts);
          await this.#writeText(
            this.pathname, JSON.stringify({ posts: retryPosts }, null, 2) + '\n',
            'application/json', {},
          );
          if (retryOutcome?.audit) {
            await this.#audit({ ts: new Date().toISOString(), ...retryOutcome.audit });
          }
          return structuredClone(retryOutcome?.result);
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
