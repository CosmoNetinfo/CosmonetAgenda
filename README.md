# Cosmonet Agenda 👽

Agenda Android personale di Cosmonet.info: calendario scorrevole dei post programmati e pubblicati, anteprima con testo e immagine come su Facebook, statistiche e sincronizzazione MCP con Cosmo.

## App Android
Kotlin + Jetpack Compose, blu notte Cosmo. Dati iniziali veri (66 post) in `app/src/main/assets/dati.json`, immagini in assets (`.b64`, decodificate in app).

## Backend + MCP
`backend/` Node zero dipendenze: REST `/api/posts`, MCP JSON-RPC `/mcp` (list_posts, upsert_post, stats), Bearer token da variabile `AGENDA_TOKEN`, audit log. Nessun token Facebook nell'APK. Vedi `backend/README.md`.

## CI e release APK
Il file workflow è in `docs/ci-android.yml`: va copiato in `.github/workflows/android.yml` dal proprietario (permesso workflows). Compila APK release, lo allega come artifact e, sui tag `v*`, crea la GitHub Release con APK scaricabile.

## Installazione
Scarica `CosmonetAgenda-v1.0.0.apk` dalla Release, aprilo sul telefono e consenti l'installazione da questa fonte. Si installa sopra le versioni precedenti.

Landing: `docs/index.html` (GitHub Pages dalla cartella docs).
