# Cosmonet Agenda 👽

**L'agenda Android personale di [CosmoNet.info](https://www.cosmonet.info/): tutti i post programmati e pubblicati in un calendario scorrevole, con testo e immagine di ogni post, anteprima come su Facebook e statistiche a colpo d'occhio.**

Nasce da un'esigenza semplice di Daniele Spalletti, fondatore e autore unico di CosmoNet.info: dal telefono, la coda dei post programmati di Facebook si vede male. Cosmonet Agenda mette invece i giorni in fila, uno dopo l'altro, e per ogni post mostra subito **ora, rubrica, immagine, testo e stato** (programmato, uscito, da controllare). Così si capisce in pochi secondi cosa esce oggi, cosa manca domani e dove rischia di esserci un doppione.

![Mockup Cosmonet Agenda: agenda scorrevole, anteprima post e statistiche](docs/images/mockup-agenda.svg)

> Mockup di studio dell'app. Le tre schermate guida sono: **Agenda** scorrevole con le immagini dei post, **Anteprima** del singolo post come uscirà su Facebook, **Statistiche** settimanali.

## Perché esiste: lo studio del problema

CosmoNet.info pubblica ogni giorno più rubriche sulla Pagina Facebook (Accadde oggi, Consiglio Rapido, Lo sapevi che?, vignette di Cosmo e Cosma, lezioni AI, quiz, post serali) e contenuti su Instagram e Threads. Con così tante uscite, i rischi veri sono tre:

1. **Non vedere la coda**: Facebook dal telefono mostra i programmati in modo scomodo; un buco o un doppione si scopre tardi.
2. **Non ricordare il contenuto**: titolo e orario non bastano; serve vedere **testo e immagine** come li vedranno i lettori.
3. **Lavorare in due senza una base comune**: Daniele decide e approva, Cosmo (l'assistente) prepara, programma e monitora. Entrambi devono guardare la stessa agenda.

Da qui le scelte di progetto:

- **Calendario scorrevole per giorni**, non una griglia mensile: sul telefono si scorre con il pollice, come un feed.
- **Immagine vera di ogni post** nella scheda, grande e riconoscibile, non un'icona generica.
- **Badge di stato** chiari: `Programmato`, `Uscito`, `Da controllare`.
- **Filtri per rubrica** per isolare, ad esempio, solo le vignette o solo Accadde oggi.
- **Un connettore MCP** perché Cosmo possa leggere la coda, aggiungere bozze, segnalare buchi e doppioni e registrare gli ID dei post programmati.
- **Nessun token Facebook nell'app**: l'agenda mostra e organizza, non pubblica. Pubblicazione e approvazione dei testi restano un passo separato e controllato da Daniele.

## Cosa fa

### 📅 Agenda scorrevole
- Giorni in sequenza con data e giorno della settimana.
- Per ogni post: **ora, rubrica, immagine, anteprima del testo e stato**.
- Filtri per rubrica per controllare una serie alla volta.
- Dati iniziali veri: **66 post** dal 17 dicembre 2026 al 6 gennaio 2027 in `app/src/main/assets/dati.json`, con le immagini in `app/src/main/assets/immagini/`.

### 👀 Anteprima post
- Testo completo e immagine grande, come appariranno su Facebook.
- Utile per l'ultimo controllo prima dell'uscita: refusi, immagine sbagliata, orario da spostare.

### 📊 Statistiche
- Conteggio dei post per rubrica e per stato.
- Base per collegare in futuro visualizzazioni, interazioni e follower della Pagina.

### 👽 Sincronizzazione con Cosmo (MCP)
- Cosmo legge l'agenda dal backend tramite **MCP** (Model Context Protocol).
- Può elencare i post, inserire o aggiornare bozze e leggere le statistiche della coda.
- Daniele vede gli stessi dati dall'app Android: **una sola agenda per entrambi**.

## Architettura

![Architettura: app Android, backend REST+MCP e Cosmo, senza token Facebook](docs/images/architettura-mcp.svg)

| Pezzo | Tecnologia | Ruolo |
|---|---|---|
| App Android | Kotlin + Jetpack Compose | Agenda, anteprima, statistiche sul telefono di Daniele |
| Dati iniziali | JSON + immagini in assets | 66 post veri già dentro l'APK, funziona subito e offline |
| Backend | Node.js ≥ 20, zero dipendenze | Custodisce l'agenda condivisa, audit delle modifiche |
| REST | `/api/posts` | Lettura e modifica dei post per l'app e gli strumenti |
| MCP | `/mcp` (JSON-RPC 2.0) | Tool per Cosmo: `list_posts`, `upsert_post`, `stats` |
| CI / Release | GitHub Actions | Compila l'APK, artifact a ogni push, Release sui tag `v*` |
| Landing | `docs/index.html` | Pagina di presentazione (GitHub Pages dalla cartella `docs`) |

### Il backend e il connettore MCP

Il backend sta in [`backend/`](backend/README.md) ed è volutamente piccolo: Node senza dipendenze, dati in un file JSON, audit log in JSON Lines. Espone la stessa agenda in due modi, con la **stessa autenticazione Bearer**:

- **REST**: `GET /api/posts`, `GET /api/posts/:id`, `POST /api/posts`, `PATCH /api/posts/:id`
- **MCP**: `POST /mcp` con i tool `list_posts` (filtri per stato, canale, ricerca), `upsert_post` (crea o aggiorna) e `stats` (totali, conteggi, prossimo post programmato)

Modello di un post:

```json
{
  "id": "vignetta-16",
  "title": "Vignetta Cosmo e Cosma N.16",
  "body": "Testo del post",
  "channel": "facebook",
  "status": "scheduled",
  "scheduledAt": "2026-12-27T09:00:00.000Z",
  "tags": ["vignetta"],
  "url": null,
  "notes": ""
}
```

Canali previsti: `facebook`, `instagram`, `threads`, `telegram`, `whatsapp`, `x`, `youtube`, `tiktok`, `blog`, `altro`.
Stati previsti: `draft` (bozza), `scheduled` (programmato), `published` (uscito), `archived` (archiviato).

### Sicurezza (regole non negoziabili)

- Il token di accesso sta **solo** nella variabile d'ambiente `AGENDA_TOKEN` (minimo 16 caratteri, consigliati 32+ casuali). Mai nel repository, mai nell'APK, mai nei log.
- Senza token il server si chiude da solo (`500 server_misconfigured`): meglio chiuso che aperto.
- Ogni richiesta richiede `Authorization: Bearer <token>`, con confronto a tempo costante.
- **Nessun token Facebook, Instagram o di altri social** passa dal backend o dall'app: l'agenda non pubblica nulla. Campi con nomi tipo `*token*`, `*secret*`, `*password*` vengono rifiutati.
- Niente CORS, corpo massimo 64 KB, header di sicurezza, audit log senza token e senza testo dei post.

Dettagli completi, esempi `curl` e configurazione del client MCP in [`backend/README.md`](backend/README.md).

## Installazione sul telefono (APK)

L'app non è sul Play Store: si installa dall'APK pubblicato nelle Release di questo repository.

1. Apri la sezione **Releases** di questo repository dal telefono.
2. Scarica `CosmonetAgenda-v1.0.0.apk` (o la versione più recente).
3. Apri il file scaricato e, se Android lo chiede, consenti l'installazione da questa fonte (browser o file manager).
4. Tocca **Installa**. Le versioni nuove si installano sopra le precedenti, senza disinstallare.

Requisiti: Android 8.0 o superiore (`minSdk 26`), target Android 15 (`targetSdk 35`), versione `1.0.0`.

## CI e release

Il workflow [`.github/workflows/android.yml`](.github/workflows/android.yml) (copia di studio in `docs/ci-android.yml`) a ogni push su `main`:

1. esegue i test del backend (`node --test`, 6/6 verdi);
2. compila l'APK release con Gradle;
3. lo allega come artifact `CosmonetAgenda-APK`;
4. sui tag `v*` crea la **GitHub Release** con l'APK scaricabile.

Per pubblicare una nuova versione: **Releases → Draft a new release → tag `v1.0.0` (o successivo) → Publish**. La CI allega l'APK alla release.

## Deploy del backend (per la sincronizzazione MCP)

Finché il backend non è online, l'app funziona con i dati iniziali incorporati. Per la sincronizzazione viva tra app e Cosmo serve il deploy, con `AGENDA_TOKEN` impostata dal proprietario:

- **Render (consigliato)**: `backend/render.yaml` descrive servizio e disco persistente da 1 GB. Nota onesta: il disco persistente richiede un piano a pagamento; sul piano gratuito i dati si perdono ai riavvii.
- **Vercel (solo prova)**: `backend/api/index.js` + `vercel.json`, ma il filesystem è effimero: va bene per provare API e MCP, non per i dati veri.

Passi e verifiche (`/healthz`, `401` senza token) in [`backend/README.md`](backend/README.md).

## Sviluppo locale

```sh
# Backend + test
cd backend
AGENDA_TOKEN=un-token-lungo-e-casuale npm test

# App Android (serve Android SDK / Android Studio)
gradle assembleRelease --no-daemon
# APK in app/build/outputs/apk/release/app-release.apk
```

## Struttura del repository

```text
CosmonetAgenda/
├── app/                  # App Android Kotlin + Jetpack Compose
│   └── src/main/
│       ├── assets/       # dati.json (66 post) e immagini dei post
│       └── java/         # MainActivity e interfaccia
├── backend/              # Backend Node zero dipendenze: REST + MCP
│   ├── src/              # Handler API/MCP, store, audit
│   └── test/             # Test node --test
├── docs/
│   ├── index.html        # Landing di presentazione
│   ├── ci-android.yml    # Copia di studio del workflow CI
│   └── images/           # Mockup e diagramma architettura (SVG)
└── .github/workflows/    # CI Android: test, APK, Release su tag
```

## Limiti onesti

- Facebook non espone tutta la coda dei programmati in modo completo: l'agenda è alimentata a ogni programmazione e riconciliata con gli ID reali dei post.
- I 66 post iniziali sono una fotografia di partenza: senza backend online, l'app non si aggiorna da sola con le nuove programmazioni.
- Le statistiche di visualizzazioni e interazioni arriveranno con il collegamento ai dati della Pagina; oggi l'app mostra conteggi per rubrica e stato.
- L'app è a uso personale di Daniele per CosmoNet.info: non è un prodotto pubblico e non è sul Play Store.

## Roadmap

- [ ] Backend online con token del proprietario e connettore MCP collegato a Cosmo
- [ ] Sincronizzazione app ↔ backend (l'app legge e scrive l'agenda viva)
- [ ] Statistiche Pagina: visualizzazioni, interazioni, follower, post migliore
- [ ] Avvisi su buchi di calendario, doppioni e post da controllare
- [ ] Commenti da rispondere dentro l'anteprima del post

## Licenza

Progetto personale di Daniele Spalletti per CosmoNet.info. Nessuna licenza open source dichiarata al momento: codice e contenuti restano dell'autore.

---

*CosmoNet.info — tecnologia spiegata in italiano semplice, gratis, senza pubblicità invasiva. 👽*
