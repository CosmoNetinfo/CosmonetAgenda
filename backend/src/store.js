// Store JSON su file: scritture serializzate e atomiche (tmp + rename).
// Nessuna dipendenza esterna: solo moduli nativi di Node >= 20.
import { mkdir, readFile, rename, writeFile, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class JsonStore {
  #queue = Promise.resolve();
  #cache = null;

  constructor(dataFile, auditFile) {
    this.dataFile = dataFile;
    this.auditFile = auditFile;
  }

  // Serializza tutte le operazioni: niente scritture concorrenti sul file.
  #enqueue(fn) {
    const run = this.#queue.then(fn, fn);
    // La coda non deve restare "avvelenata" da un errore precedente.
    this.#queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async #load() {
    if (this.#cache) return this.#cache;
    try {
      const raw = await readFile(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.posts)) {
        throw new Error(`File dati non valido: ${this.dataFile}`);
      }
      this.#cache = parsed;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.#cache = { posts: [] };
    }
    return this.#cache;
  }

  async #persist() {
    await mkdir(dirname(this.dataFile), { recursive: true });
    const tmp = `${this.dataFile}.tmp-${process.pid}`;
    await writeFile(tmp, JSON.stringify(this.#cache, null, 2) + '\n', 'utf8');
    await rename(tmp, this.dataFile);
  }

  async #audit(entry) {
    // Audit log JSON Lines. Mai token, mai corpo del post: solo metadati.
    try {
      await mkdir(dirname(this.auditFile), { recursive: true });
      await appendFile(this.auditFile, JSON.stringify(entry) + '\n', 'utf8');
    } catch {
      // L'audit non deve far fallire la richiesta già andata a buon fine.
    }
  }

  /** Legge una copia profonda dei post. */
  list() {
    return this.#enqueue(async () => structuredClone((await this.#load()).posts));
  }

  /**
   * Mutazione atomica: `mutator(posts)` modifica l'array in memoria e
   * restituisce { result, audit } oppure lancia un errore con .status.
   * Se il mutator lancia, nulla viene scritto su disco.
   */
  mutate(mutator) {
    return this.#enqueue(async () => {
      const data = await this.#load();
      const before = structuredClone(data.posts);
      let outcome;
      try {
        outcome = mutator(data.posts);
      } catch (err) {
        data.posts = before; // rollback in memoria
        throw err;
      }
      await this.#persist();
      if (outcome?.audit) {
        await this.#audit({ ts: new Date().toISOString(), ...outcome.audit });
      }
      return structuredClone(outcome?.result);
    });
  }
}
