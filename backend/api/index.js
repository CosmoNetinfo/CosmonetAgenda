// Entry point Vercel (serverless): stesso handler del server Node.
// Storage persistente: Vercel Blob privato (agenda/posts.json), attivato
// collegando uno store Blob al progetto (BLOB_READ_WRITE_TOKEN oppure OIDC).
// Variabili richieste: AGENDA_TOKEN, AGENDA_READ_TOKEN. Vedi README.md.
import { createHandler } from '../src/app.js';

export default createHandler();
