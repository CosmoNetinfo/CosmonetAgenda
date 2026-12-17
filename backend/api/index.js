// Entry point Vercel (serverless): stesso handler del server Node.
// Attenzione: su Vercel il filesystem è effimero, i dati in /tmp si perdono
// a ogni cold start. Per l'uso vero preferire Render con disco persistente
// (vedi README.md). AGENDA_TOKEN va impostata nelle Environment Variables.
import { createHandler } from '../src/app.js';

export default createHandler();
