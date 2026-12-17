# Cosmonet Agenda — backend MCP online

## Cosa abbiamo scelto

- **Vercel** ospita il backend e il server MCP.
- **Vercel Blob privato** conserva i post in modo persistente.
- Supabase non serve per questa agenda: sarebbe un altro account e un altro database da mantenere.
- L'app Android legge i post futuri dal backend e conserva una copia sul telefono.
- Muse scrive i nuovi post tramite MCP. Non pubblica nulla da sola sui social.

Indirizzo previsto:

`https://cosmonet-agenda-backend.vercel.app`

## I due token

Servono due chiavi diverse, lunghe almeno 32 caratteri casuali:

1. `AGENDA_TOKEN`: chiave di scrittura, usata solo da Muse tramite il connettore sicuro.
2. `AGENDA_READ_TOKEN`: chiave di sola lettura, inserita una volta nell'app Android.

Non incollare mai le chiavi in chat, GitHub, README o screenshot.

## Passi di Daniele su Vercel

1. Apri il progetto **cosmonet-agenda-backend** su Vercel.
2. Vai in **Settings → Environment Variables**.
3. Aggiungi `AGENDA_TOKEN`, scegli **Production** e incolla una chiave lunga casuale.
4. Aggiungi `AGENDA_READ_TOKEN`, scegli **Production** e incolla una seconda chiave diversa.
5. Salva e fai **Redeploy** dell'ultimo deployment di produzione.
6. Dimmi solo “fatto”: non mandarmi le chiavi.

## Collegamento Muse

Dopo il redeploy, Muse apre la pagina sicura del connettore **Cosmonet Agenda**. Daniele incolla lì soltanto `AGENDA_TOKEN`. La chiave resta nel gestore sicuro di Muse e non nei file.

## Collegamento app Android

1. Installa la nuova versione dell'app.
2. Tocca **Collegamento**.
3. Lascia l'indirizzo già compilato.
4. Incolla `AGENDA_READ_TOKEN`.
5. Tocca **Salva e aggiorna**.
6. Se vedi **Online**, i post futuri arrivano dal backend. Se sei senza rete, l'app mostra l'ultima copia salvata.

## Verifica

- `GET /healthz` deve rispondere `ok: true`.
- Senza token, `/api/app-posts` e `/mcp` devono rispondere `401`.
- Con la chiave di lettura, l'app deve vedere gli 82 post iniziali.
- Con la chiave di lettura non si può scrivere.
- Con la chiave MCP, Muse può leggere, aggiungere e aggiornare post.

## Limiti onesti

- Facebook non consegna a Muse tutta la coda programmata: Muse registra nell'agenda ogni post quando lo programma.
- Le immagini già nell'APK restano locali. I post futuri possono avere un indirizzo immagine HTTPS; senza immagine remota, l'app mostra il segnaposto CosmoNet.
- Blob conserva un documento JSON: va bene per uso personale e poche scritture. Non è un database per migliaia di utenti contemporanei.
