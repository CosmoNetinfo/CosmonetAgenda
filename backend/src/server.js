// Avvio locale / Render: node src/server.js
// Variabili d'ambiente: AGENDA_TOKEN (obbligatoria), PORT, HOST,
// AGENDA_DATA_FILE, AGENDA_AUDIT_FILE. Vedi README.md.
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '0.0.0.0';

if (!process.env.AGENDA_TOKEN || process.env.AGENDA_TOKEN.length < 16) {
  console.error('[agenda] ATTENZIONE: AGENDA_TOKEN mancante o troppo corta (min. 16 caratteri). Le API risponderanno 500 finché non la imposti.');
}

createApp().listen(port, host, () => {
  console.log(`[agenda] CosmonetAgenda in ascolto su http://${host}:${port} (REST /api/posts, MCP /mcp)`);
});
