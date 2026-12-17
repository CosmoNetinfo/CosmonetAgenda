# CosmonetAgenda — backend + MCP

Backend sicuro dell'agenda editoriale di Cosmonet: tiene l'elenco dei post
programmati (titolo, testo, canale, stato, data) e lo espone in due modi,
con la **stessa autenticazione**:

- **REST**: `GET /api/posts`, `GET /api/posts/:id`, `POST /api/posts`,
  `PATCH /api/posts/:id`
- **MCP** (JSON-RPC 2.0): `POST /mcp` con tool `list_posts`, `upsert_post`, `stats`

Node ≥ 20, **zero dipendenze** (solo moduli nativi). Dati in un file JSON,
audit log in formato JSON Lines.

## Sicurezza (regole non negoziabili)

- Il token di accesso sta **solo** nella variabile d'ambiente `AGENDA_TOKEN`
  (minimo 16 caratteri, consigliati 32+ casuali). Mai hardcoded, mai nel repo,
  mai nei log. Senza token il server risponde `500 server_misconfigured`
  (fail-closed: meglio chiuso che aperto).
- Ogni richiesta a `/api/*` e `/mcp` richiede `Authorization: Bearer <token>`;
  confronto a tempo costante (`timingSafeEqual`).
- **Nessun token Facebook** (né Instagram, né altri social) passa di qui:
  questo backend custodisce solo l'agenda, non pubblica nulla. I campi con
  nomi tipo `*token*`, `*secret*`, `*password*`, `api_key` vengono rifiutati
  con `400`, e l'allowlist dei campi è stretta (campo extra = `400`).
- Nessun header CORS: nessun sito esterno può chiamare l'API dal browser.
- Corpo massimo 64 KB, solo `application/json`, header di sicurezza
  (`no-store`, `nosniff`, `frame DENY`, CSP `default-src 'none'`).
- Audit log (`AGENDA_AUDIT_FILE`): una riga JSON per creazione/modifica con
  data, azione, id e via (`rest`/`mcp`). Mai token, mai testo dei post.

## Avvio locale

```sh
cd backend-src
AGENDA_TOKEN="$(openssl rand -hex 32)" npm start   # http://localhost:3000
npm test                                            # test con node --test
```

Variabili d'ambiente:

| Variabile | Obbligatoria | Default | Note |
|---|---|---|---|
| `AGENDA_TOKEN` | sì | — | Bearer token, min. 16 caratteri |
| `PORT` | no | `3000` | Render/Vercel la impostano loro |
| `HOST` | no | `0.0.0.0` | |
| `AGENDA_DATA_FILE` | no | `data/posts.json` | Su Vercel: `/tmp/...` (effimero) |
| `AGENDA_AUDIT_FILE` | no | `data/audit.log` | Su Vercel: `/tmp/...` (effimero) |

Vedi `.env.example` per l'elenco (senza valori veri: il token vero non va
mai scritto in un file del repository).

## Modello post

```json
{
  "id": "vignetta-1",
  "title": "Vignetta Cosmo e Cosma",
  "body": "Testo del post",
  "channel": "facebook",
  "status": "scheduled",
  "scheduledAt": "2026-12-20T09:00:00.000Z",
  "tags": ["vignetta"],
  "url": null,
  "notes": "",
  "createdAt": "…", "updatedAt": "…"
}
```

- `channel`: `facebook`, `instagram`, `threads`, `telegram`, `whatsapp`,
  `x`, `youtube`, `tiktok`, `blog`, `altro`
- `status`: `draft`, `scheduled`, `published`, `archived`
- `id` opzionale in creazione (generato se manca); `POST` con id esistente
  risponde `409` (per aggiornare: `PATCH` o tool MCP `upsert_post`).

Esempi:

```sh
TOKEN=...   # lo stesso valore di AGENDA_TOKEN, tenuto fuori dal repo
curl -H "Authorization: Bearer $TOKEN" "https://TUO-HOST/api/posts?status=scheduled"
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Quiz PC lento","channel":"facebook","status":"draft"}' \
  https://TUO-HOST/api/posts
curl -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"status":"published"}' https://TUO-HOST/api/posts/ID-DEL-POST
```

## MCP

`POST /mcp`, JSON-RPC 2.0, stesso Bearer token. Metodi: `initialize`, `ping`,
`tools/list`, `tools/call`. Tool:

- `list_posts` — argomenti opzionali `status`, `channel`, `q`, `limit`, `offset`
- `upsert_post` — campi del post (`title` obbligatorio); con `id` esistente aggiorna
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

## Deploy

### Render (consigliato: dati persistenti)

Lo store è un file JSON: serve un disco che non si cancelli a ogni riavvio.
Render offre i persistent disk; è già tutto descritto in `render.yaml`
(servizio web Node 20, disco da 1 GB su `/var/data`, health check `/healthz`).

1. Su Render: **New → Blueprint**, collega il repository, scegli `render.yaml`.
2. Quando chiede `AGENDA_TOKEN`, incolla un token lungo e casuale
   (es. generato con `openssl rand -hex 32`). Non finisce nel repo.
3. Deploy. Verifica: `curl https://TUO-HOST/healthz` → `{"ok":true,...}`,
   e `GET /api/posts` senza token → `401`.

Nota: il disco persistente richiede un piano a pagamento su Render; sul piano
gratuito il filesystem è effimero e i dati si perdono ai riavvii.

### Vercel (solo prova/demo)

`api/index.js` + `vercel.json` espongono lo stesso handler come funzione
serverless. **Attenzione**: su Vercel il filesystem è effimero (solo `/tmp`
scrivibile, cancellato ai cold start), quindi l'agenda **non è persistente**:
va bene per provare API e MCP, non per i dati veri.

1. Importa il repository su Vercel, root directory `backend-src`.
2. **Settings → Environment Variables**: imposta `AGENDA_TOKEN`.
3. Deploy e verifica `/healthz` e il `401` senza token come sopra.

## Test

```sh
npm test   # node --test, nessuna dipendenza da installare
```

Coprono: auth (401 senza/con token sbagliato, anche su MCP), CRUD REST,
409 su id duplicato, rifiuto di campi extra e di token Facebook, tool MCP
(`list_posts`/`upsert_post`/`stats`), persistenza su file, audit log senza
token, comportamento fail-closed senza `AGENDA_TOKEN`.
