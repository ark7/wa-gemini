import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { resolveDataDir } from './db/database.js';

const customDataEnv = path.join(resolveDataDir(), '.env');
if (fs.existsSync(customDataEnv)) {
  dotenv.config({ path: customDataEnv });
}
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });
dotenv.config();

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST?.trim();
const { server, whatsapp, orchestrator, slaAlarm, workspaceSync, updater, db } = createApp();

const onListening = () => {
  const hostLabel = HOST || 'localhost';
  console.log(`WA-Gemini server listening on http://${hostLabel}:${PORT} (v${updater.getPackageVersion()})`);
  workspaceSync.startAutoSyncScheduler();
  updater.startAutoCheckScheduler();
  slaAlarm.startScheduler();
  if (whatsapp.hasSavedAuth()) {
    whatsapp.connect().catch((err) => {
      console.error('Auto-reconnect WhatsApp failed:', err);
    });
  }
};

if (HOST) {
  server.listen(PORT, HOST, onListening);
} else {
  server.listen(PORT, onListening);
}

const shutdown = async () => {
  orchestrator.clearAllTimers();
  slaAlarm.stopScheduler();
  workspaceSync.stopAutoSyncScheduler();
  updater.stopAutoCheckScheduler();
  await whatsapp.shutdown();
  db.close();
  server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Guard against transient Baileys/network unhandled rejections (e.g. Boom bad-request 400
// inside sendRetryRequest/assertSessions) so the desktop backend never dies silently.
process.on('unhandledRejection', (reason) => {
  const err = reason as { message?: string; isBoom?: boolean; output?: { statusCode?: number }; stack?: string };
  const status = err?.output?.statusCode;
  const label = err?.message || String(reason);
  console.error(
    `[WA-Gemini] Unhandled promise rejection (kept alive)${status ? ` [status=${status}]` : ''}: ${label}`,
  );
  if (err?.stack) {
    console.error(err.stack);
  }
});
