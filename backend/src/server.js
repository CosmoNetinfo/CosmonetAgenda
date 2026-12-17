// Avvio locale / Render: node src/server.js
// Variabili: AGENDA_TOKEN (obbligatoria), AGENDA_READ_TOKEN (sola lettura),
// BLOB_READ_WRITE_TOKEN (storage Blob privato; senza, file locale), PORT,
// HOST, AGENDA_DATA_FILE, AGENDA_AUDIT_FILE. Vedi README.md.
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';

if (!process.env.AGENDA_TOKEN || process.env.AGENDA_TOKEN.length < 16) {
  console.error('[agenda] ATTENZIONE: AGENDA_TOKEN mancante o troppo corta (min. 16 caratteri). Scrittura e MCP risponderanno 500 finché non la imposti.');
}
if (!process.env.AGENDA_READ_TOKEN || process.env.AGENDA_READ_TOKEN.length < 16) {
  console.error('[agenda] AGENDA_READ_TOKEN mancante o troppo corta: la sola lettura per l\'app è disattivata (resta AGENDA_TOKEN).');
}

createApp().listen(port, host, () => {
  console.log(`[agenda] CosmonetAgenda in ascolto su http://${host}:${port} (REST /api/posts, /api/app-posts, MCP /mcp)`);
});
