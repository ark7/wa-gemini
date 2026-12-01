import dotenv from 'dotenv';
import path from 'node:path';
import { createApp } from './app.js';

dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });
dotenv.config();

const PORT = Number(process.env.PORT) || 3001;
const { server, whatsapp, orchestrator, workspaceSync, db } = createApp();

server.listen(PORT, () => {
  console.log(`WA-Gemini server listening on http://localhost:${PORT}`);
  workspaceSync.startAutoSyncScheduler();
  if (whatsapp.hasSavedAuth()) {
    whatsapp.connect().catch((err) => {
      console.error('Auto-reconnect WhatsApp failed:', err);
    });
  }
});

const shutdown = async () => {
  orchestrator.clearAllTimers();
  workspaceSync.stopAutoSyncScheduler();
  await whatsapp.shutdown();
  db.close();
  server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
