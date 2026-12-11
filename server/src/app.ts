import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { Server as SocketServer } from 'socket.io';
import { createDatabase } from './db/database.js';
import { AppRepository } from './db/repositories.js';
import { LlmService, type LlmServiceInterface } from './services/llm.js';
import { KbSourcesService } from './services/kbSources.js';
import { RagService } from './services/rag.js';
import { TrainerService } from './services/trainer.js';
import { WhatsAppService } from './services/whatsapp.js';
import { OrchestratorService } from './services/orchestrator.js';
import { SlaAlarmService } from './services/slaAlarm.js';
import { GoogleDriveService } from './services/gdrive.js';
import { LocalFilesService } from './services/localFiles.js';
import { WorkspaceSyncService } from './services/workspaceSync.js';
import { UpdaterService } from './services/updater.js';
import { createWhatsappRouter } from './routes/whatsapp.js';
import { createConversationsRouter } from './routes/conversations.js';
import { createContactsRouter } from './routes/contacts.js';
import { createLeadsRouter } from './routes/leads.js';
import { createKnowledgeRouter } from './routes/knowledge.js';
import { createTrainingRouter } from './routes/training.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createSettingsRouter } from './routes/settings.js';
import { createSlaAlarmsRouter } from './routes/slaAlarms.js';
import { createGDriveRouter } from './routes/gdrive.js';
import { createLocalFilesRouter } from './routes/localFiles.js';
import { createUpdaterRouter } from './routes/updater.js';

export interface CreateAppOptions {
  dbPath?: string;
  authDir?: string;
  llmService?: LlmServiceInterface;
  projectRoot?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const db = createDatabase(options.dbPath);
  const repo = new AppRepository(db);
  const llm = options.llmService || new LlmService(repo);
  const rag = new RagService(repo, llm);
  const kbSources = new KbSourcesService(repo, rag);
  const trainer = new TrainerService(repo, llm, rag);
  const whatsapp = new WhatsAppService(repo, options.authDir);
  const gdrive = new GoogleDriveService(repo);
  const localFiles = new LocalFilesService(repo);
  const orchestrator = new OrchestratorService(repo, llm, rag, trainer, whatsapp, gdrive, localFiles);
  const slaAlarm = new SlaAlarmService(repo, whatsapp);
  const workspaceSync = new WorkspaceSyncService(repo, gdrive, rag);
  const updater = new UpdaterService(repo, options.projectRoot);

  whatsapp.setMessageHandlers({
    onIncomingCustomerMessage: async (msg) => {
      await orchestrator.handleIncomingMessage({
        ...msg,
        isSimulated: false,
        immediate: false,
      });
    },
    onHumanEchoMessage: (jid, waMessageId, text, media) => {
      orchestrator.handleExternalHumanEcho(jid, waMessageId, text, media);
    },
    onExternalMessageEdit: (jid, targetWaMessageId, newText) => {
      orchestrator.handleExternalMessageEdit(jid, targetWaMessageId, newText);
    },
    onExternalMessageRevoke: (jid, targetWaMessageId) => {
      orchestrator.handleExternalMessageRevoke(jid, targetWaMessageId);
    },
  });

  const app = express();
  const server = http.createServer(app);
  const io = new SocketServer(server, {
    cors: { origin: '*' },
  });

  whatsapp.attachSocketServer(io);
  orchestrator.attachSocketServer(io);
  slaAlarm.attachSocketServer(io);
  updater.attachSocketServer(io);

  app.use(cors());
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: updater.getPackageVersion(),
      whatsapp: whatsapp.getStatus().status,
    });
  });

  app.use('/api/whatsapp', createWhatsappRouter(whatsapp, orchestrator));
  app.use('/api/conversations', createConversationsRouter(repo, orchestrator));
  app.use('/api/contacts', createContactsRouter(repo, whatsapp, io));
  app.use('/api', createLeadsRouter(repo, whatsapp, io));
  app.use('/api/knowledge', createKnowledgeRouter(repo, rag, kbSources, io));
  app.use('/api', createTrainingRouter(repo, trainer));
  app.use('/api/dashboard', createDashboardRouter(repo));
  app.use(
    '/api/settings',
    createSettingsRouter(repo, llm, {
      onSettingsChanged: () => orchestrator.onGlobalAutoAnswerConfigChanged(),
    }),
  );
  app.use('/api/sla-alarms', createSlaAlarmsRouter(slaAlarm));
  app.use('/api/gdrive', createGDriveRouter(repo, gdrive, workspaceSync, io));
  app.use('/api/local-files', createLocalFilesRouter(localFiles));
  app.use('/api/updater', createUpdaterRouter(repo, updater));

  // Explicit JSON 404 for unknown /api routes so they never fall through to index.html (200 OK)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Endpoint API tidak ditemukan. Pastikan server WA-Gemini sudah di-restart ke versi terbaru.',
    });
  });

  // Serve client production build if available
  const envProjectRoot = process.env.WA_GEMINI_PROJECT_ROOT?.trim();
  const staticCandidates = [
    process.env.WA_GEMINI_STATIC_DIR?.trim(),
    envProjectRoot ? path.join(path.resolve(envProjectRoot), 'client', 'dist') : '',
    path.resolve(__dirname, '..', '..', '..', 'client', 'dist'),
    path.resolve(process.cwd(), '..', 'client', 'dist'),
    path.resolve(process.cwd(), 'client', 'dist'),
  ].filter((p): p is string => Boolean(p));

  const staticDir = staticCandidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) || null;

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  return {
    app,
    server,
    io,
    db,
    repo,
    llm,
    rag,
    kbSources,
    trainer,
    whatsapp,
    orchestrator,
    slaAlarm,
    gdrive,
    localFiles,
    workspaceSync,
    updater,
  };
}
