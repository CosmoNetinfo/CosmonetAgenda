# CosmonetAgenda — backend + MCP

Backend sicuro dell'agenda editoriale di Cosmonet: tiene l'elenco dei post
programmati e lo espone in tre modi:

- **REST**: `GET /api/posts`, `GET /api/posts/:id`, `POST /api/posts`,
  `PATCH /api/posts/:id`
- **Formato app Android**: `GET /api/app-posts` (array come `dati.json`)
- **MCP** (JSON-RPC 2.0): `POST /mcp` con tool `list_posts`, `upsert_post`, `stats`

**Storage persistente gratuito: Vercel Blob privato** (documento
`agenda/posts.json` + audit `agenda/audit.jsonl`). Niente Supabase, niente
database da pagare o mantenere. Senza Blob configurato, fallback su file
JSON locale (sviluppo e test). Al primo avvio con storage vuoto viene
caricato il **seed iniziale: gli 82 post dell'app**
(`data/seed-posts.json`, generato da `../app/src/main/assets/dati.json` con
`npm run seed`); dopo, la fonte di verità è lo storage.

Node ≥ 20, una sola dipendenza: `@vercel/blob`.

## Sicurezza (regole non negoziabili)

- **Due token separati, solo da variabili d'ambiente**, mai hardcoded, mai
  nel repo, mai nei log (minimo 16 caratteri, consigliati 32+ casuali,
  **diversi tra loro**):
  - `AGENDA_TOKEN` — scrittura REST + MCP (lo tiene Cosmo/Claude, non l'app);
  - `AGENDA_READ_TOKEN` — **sola lettura**: `GET /api/posts`,
    `GET /api/posts/:id`, `GET /api/app-posts`. Con questo token scrittura
    e MCP rispondono `403`. È il token da dare all'app Android: se trapelasse,
    si potrebbe solo leggere l'agenda, non modificarla.
  Senza `AGENDA_TOKEN` scrittura e MCP rispondono
  `500 server_misconfigured` (fail-closed: meglio chiuso che aperto); la
  lettura resta possibile se `AGENDA_READ_TOKEN` è impostata.
- Confronto token a tempo costante (`timingSafeEqual`).
- **Blob sempre privato** (`access: 'private'`): nessun URL pubblico dei
  dati. Il token Blob (`BLOB_READ_WRITE_TOKEN`, impostato da Vercel quando
  colleghi lo store, oppure OIDC) resta solo sul server: mai nell'app.
- **Nessun token Facebook** (né Instagram, né altri social) passa di qui:
  questo backend custodisce solo l'agenda, non pubblica nulla. I campi con
  nomi tipo `*token*`, `*secret*`, `*password*`, `api_key` vengono rifiutati
  con `400`, e l'allowlist dei campi è stretta (campo extra = `400`).
- Nessun header CORS: nessun sito esterno può chiamare l'API dal browser.
- Corpo massimo 256 KB, solo `application/json`, header di sicurezza
  (`no-store`, `nosniff`, `frame DENY`, CSP `default-src 'none'`).
- Audit (`agenda/audit.jsonl` su Blob, file locale nel fallback): una riga
  JSON per creazione/modifica con data, azione, id e via (`rest`/`mcp`),
  tetto 1.000 righe su Blob. Mai token, mai testo dei post.
- `GET /healthz` è pubblico ma dice solo booleani, senza segreti e senza
  chiamare Blob: `{"ok":true,"storage":"blob"|"file","configured":true,
  "writeConfigured":…,"readConfigured":…}`.

## Storage Blob: come funziona e limiti di concorrenza

- Letture: `get('agenda/posts.json', {access:'private', useCache:false})` —
  sempre l'ultima versione, niente cache CDN. Scritture: `put` con
  `allowOverwrite`, `addRandomSuffix:false`, `cacheControlMaxAge:60` (il
  minimo accettato dall'SDK; le letture bypassano comunque la cache).
- Primo avvio: se il documento non esiste (verifica anche con `list`), viene
  creato dal seed in modalità create-only, così due istanze che partono
  insieme non si sovrascrivono.
- **Concorrenza**: ogni scrittura usa l'ETag letto (`ifMatch`). Se un'altra
  istanza ha scritto nel frattempo, il server ricarica e riprova (max 3
  volte) invece di perdere la scrittura altrui. Resta un modello a
  **singolo scrittore logico**: va benissimo per un'agenda modificata da
  una persona/un agente alla volta, non è un database multi-utente con
  transazioni. L'audit è read-modify-write con lo stesso meccanismo; in
  caso di conflitto estremo può perdere una riga di audit, mai un post.
- Costi: un documento piccolo, poche operazioni al giorno — dentro i limiti
  gratuiti di Vercel Blob (Hobby). Ogni lettura/scrittura è un'operazione
  Blob: l'app non deve interrogare `/api/app-posts` in loop stretto.

## Avvio locale

```sh
cd backend
npm install
AGENDA_TOKEN="$(openssl rand -hex 32)" \
AGENDA_READ_TOKEN="$(openssl rand -hex 32)" npm start   # http://localhost:3000
npm test                                                # node --test
npm run seed   # rigenera data/seed-posts.json dai dati dell'app
```

Senza `BLOB_READ_WRITE_TOKEN` usa il file locale `data/posts.json`
(seminato con gli 82 post al primo avvio; `data/` è gitignored tranne il seed).

Variabili d'ambiente:

| Variabile | Obbligatoria | Default | Note |
|---|---|---|---|
| `AGENDA_TOKEN` | sì | — | Scrittura + MCP, min. 16 caratteri |
| `AGENDA_READ_TOKEN` | consigliata | — | Sola lettura GET, diversa da `AGENDA_TOKEN` |
| `BLOB_READ_WRITE_TOKEN` | su Vercel | — | Impostata da Vercel collegando lo store Blob (o OIDC) |
| `AGENDA_STORAGE` | no | auto | `blob` o `file` per forzare; auto = Blob se configurato |
| `PORT` / `HOST` | no | `3000` / `0.0.0.0` | |
| `AGENDA_DATA_FILE` | no | `data/posts.json` | Solo fallback file |
| `AGENDA_AUDIT_FILE` | no | `data/audit.log` | Solo fallback file |

Vedi `.env.example` (senza valori veri: i token veri non vanno mai in un
file del repository).

## Modello post

```json
{
  "id": "fb-1226004063930321_122133051099417002",
  "title": "Lo sapevi che? Wi-Fi non è una sigla",
  "body": "Testo completo del post…",
  "channel": "facebook",
  "status": "scheduled",
  "scheduledAt": "2026-12-17T10:00:00+01:00",
  "rubrica": "Lo sapevi che?",
  "imageName": "02_2026-12-17_1000.jpg",
  "imageUrl": null,
  "externalId": "1226004063930321_122133051099417002",
  "tags": [], "url": null, "notes": "",
  "createdAt": "…", "updatedAt": "…"
}
```

- `channel`: `facebook`, `instagram`, `threads`, `telegram`, `whatsapp`,
  `x`, `youtube`, `tiktok`, `blog`, `altro`
- `status`: `draft`, `scheduled`, `published`, `archived`
- `rubrica`: testo libero (max 100). `imageName`: solo nome file, senza
  percorsi. `imageUrl`: solo `https://` o `null`. `externalId`: id esterno
  (es. Facebook) o `null`.
- `id` opzionale in creazione (generato se manca); `POST` con id esistente
  risponde `409` (per aggiornare: `PATCH` o tool MCP `upsert_post`).
- Seed: `id` stabile `fb-<externalId>`, `title` = prima riga del testo,
  `scheduledAt` ISO con offset Europe/Rome, stato `published` se la data è
  prima del 2026-12-17, altrimenti `scheduled` (i 82 post partono dal
  2026-12-17, quindi sono tutti `scheduled`).

### `GET /api/app-posts` (formato app)

Array ordinato per data, stessi campi di `dati.json` più `imageUrl` e
`status`; `data`/`ora` in Europe/Rome, `id` = `externalId` (o `id` interno
se manca), `immagine` = `imageName`, `testo` = `body`:

```json
[{"data":"2026-12-17","ora":"10:00","rubrica":"Vignetta",
  "id":"1226004063930321_122135971539417002","immagine":"01_2026-12-17_1000.jpg",
  "testo":"…","imageUrl":null,"status":"scheduled"}]
```

Esempi:

```sh
READ=...    # AGENDA_READ_TOKEN, tenuto fuori dal repo
curl -H "Authorization: Bearer $READ" https://TUO-HOST/api/app-posts
TOKEN=...   # AGENDA_TOKEN
curl -H "Authorization: Bearer $TOKEN" "https://TUO-HOST/api/posts?status=scheduled"
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Quiz PC lento","channel":"facebook","status":"draft","rubrica":"Quiz"}' \
  https://TUO-HOST/api/posts
curl -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"status":"published"}' https://TUO-HOST/api/posts/ID-DEL-POST
```

## MCP

`POST /mcp`, JSON-RPC 2.0, **solo `AGENDA_TOKEN`** (il read token riceve
`403`). Metodi: `initialize`, `ping`, `tools/list`, `tools/call`. Tool:

- `list_posts` — argomenti opzionali `status`, `channel`, `q`, `limit`, `offset`
- `upsert_post` — campi del post inclusi `rubrica`/`imageName`/`imageUrl`/
  `externalId` (`title` obbligatorio); con `id` esistente aggiorna
- `stats` — totale, conteggi per stato/canale, prossimo post programmato

Configurazione tipo per un client MCP remoto (adatta URL e token, il token
va nel gestore segreti del client, non in un file committato):

```json
{
  "mcpServers": {
    "cosmonet-agenda": {
      "url": "https://TUO-HOST/mcp",
      "headers": { "Authorization": "Bearer IL-TUO-AGENDA_TOKEN" }
    }
  }
}
```

## Deploy su Vercel (consigliato: Blob privato gratuito)

1. Importa il repository su Vercel, root directory `backend`
   (`api/index.js` + `vercel.json` espongono l'handler serverless).
2. **Storage → Create Database → Blob**, accesso **Private**, collegalo al
   progetto: Vercel imposta `BLOB_READ_WRITE_TOKEN` (o OIDC) da solo.
3. **Settings → Environment Variables**: imposta `AGENDA_TOKEN` e
   `AGENDA_READ_TOKEN` (due valori diversi, lunghi e casuali).
4. Deploy. Verifica: `curl https://TUO-HOST/healthz` →
   `{"ok":true,"storage":"blob","configured":true,…}`;
   `GET /api/app-posts` con il read token → gli 82 post del seed;
   senza token → `401`; scrittura con read token → `403`.

Nessun Supabase necessario. Render resta possibile come alternativa
(`render.yaml`, disco persistente + file locale), ma richiede un piano a
pagamento per il disco: con Blob su Vercel non serve.

## Test

```sh
npm test   # node --test; Blob simulato in memoria, nessuna rete
```

Coprono: auth (401 senza/con token sbagliato, anche su MCP), token sola
lettura (GET sì, scrittura/MCP 403), CRUD REST, 409 su id duplicato,
rifiuto di campi extra/token Facebook/`imageUrl` non https/`imageName` con
percorsi, tool MCP, persistenza su file e su Blob (seed al primo avvio,
audit senza token, conflitto ETag con retry), mapping seed 82 post e
round-trip `/api/app-posts`, fail-closed senza `AGENDA_TOKEN`.
