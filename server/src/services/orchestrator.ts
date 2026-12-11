import type { Server as SocketServer } from 'socket.io';
import { AppRepository, isLidJid, tryNormalizeWhatsAppPhone } from '../db/repositories.js';
import type {
  AiAutoAnswerChatState,
  AiMode,
  AppSettings,
  ChatMessage,
  Conversation,
  DraftMessage,
  MediaType,
  MessageSender,
  RagSourceRef,
  Tag,
} from '../types.js';
import {
  GOOGLE_DOC_MIME,
  GOOGLE_SHEET_MIME,
} from './fileViewer.js';
import { classifyMediaType, type GoogleDriveService } from './gdrive.js';
import type { LlmServiceInterface } from './llm.js';
import { detectLocalMimeType, type LocalFilesService } from './localFiles.js';
import type { RagService } from './rag.js';
import type { TrainerService } from './trainer.js';

export interface WhatsAppQuotedRef {
  waMessageId: string;
  fromMe: boolean;
  content: string;
}

export interface WhatsAppGatewayInterface {
  sendMessage(
    jid: string,
    text: string,
    options?: { simulateTyping?: boolean; quoted?: WhatsAppQuotedRef },
  ): Promise<string | null>;
  sendMediaMessage?(
    jid: string,
    input: {
      buffer?: Buffer;
      filePath?: string;
      size?: number;
      fileName: string;
      mimeType: string;
      caption?: string;
      quoted?: WhatsAppQuotedRef;
    },
  ): Promise<string | null>;
  editMessage?(jid: string, waMessageId: string, newText: string): Promise<string | null>;
  revokeMessage?(jid: string, waMessageId: string): Promise<string | null>;
  syncChatLabelChangesToWhatsApp?(
    jid: string,
    diff: { addedTags: Tag[]; removedTags: Tag[] },
  ): Promise<unknown>;
}

export const WHATSAPP_EDIT_WINDOW_MS = 15 * 60 * 1000;

export class OrchestratorService {
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly autoAnswerTimers = new Map<string, NodeJS.Timeout>();
  private readonly supervisorActivityAt = new Map<string, number>();
  private readonly autoAnswerStates = new Map<string, AiAutoAnswerChatState>();
  private readonly autoAnswerInFlight = new Set<string>();
  private autoAnswerDelayOverrideMs: number | null = null;
  private io: SocketServer | null = null;

  constructor(
    private readonly repo: AppRepository,
    private readonly llm: LlmServiceInterface,
    private readonly rag: RagService,
    private readonly trainer: TrainerService,
    private readonly wa: WhatsAppGatewayInterface,
    private readonly gdrive?: GoogleDriveService,
    private readonly localFiles?: LocalFilesService,
  ) {}

  attachSocketServer(io: SocketServer) {
    this.io = io;
  }

  setAutoAnswerDelayOverrideMs(ms: number | null) {
    this.autoAnswerDelayOverrideMs = ms;
  }

  getAutoAnswerDelayMs(settings?: AppSettings): number {
    if (this.autoAnswerDelayOverrideMs !== null) {
      return Math.max(10, this.autoAnswerDelayOverrideMs);
    }
    const raw = Number(
      settings?.ai_auto_answer_delay_seconds ?? this.repo.getSettings().ai_auto_answer_delay_seconds,
    );
    const seconds = Number.isFinite(raw) ? Math.min(3600, Math.max(10, Math.round(raw))) : 60;
    return seconds * 1000;
  }

  getAutoAnswerState(jid: string): AiAutoAnswerChatState {
    const existing = this.autoAnswerStates.get(jid);
    if (existing) return existing;
    return {
      jid,
      status: 'idle',
      triggerAt: null,
      pausedUntil: null,
      delaySeconds: Math.max(1, Math.round(this.getAutoAnswerDelayMs() / 1000)),
    };
  }

  private setAutoAnswerState(state: AiAutoAnswerChatState) {
    if (state.status === 'idle') {
      this.autoAnswerStates.delete(state.jid);
    } else {
      this.autoAnswerStates.set(state.jid, state);
    }
    this.emit('ai:auto_answer_state', state);
  }

  cancelAutoAnswer(jid: string) {
    const existingTimer = this.autoAnswerTimers.get(jid);
    const hadState = Boolean(existingTimer) || this.autoAnswerStates.has(jid);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.autoAnswerTimers.delete(jid);
    }
    if (hadState) {
      this.setAutoAnswerState({
        jid,
        status: 'idle',
        triggerAt: null,
        pausedUntil: null,
        delaySeconds: Math.max(1, Math.round(this.getAutoAnswerDelayMs() / 1000)),
      });
    }
  }

  scheduleAutoAnswer(jid: string, reason: 'incoming' | 'supervisor_pause' = 'incoming') {
    const settings = this.repo.getSettings();
    const conv = this.repo.getConversation(jid);
    if (
      settings.ai_enabled !== 'true' ||
      settings.ai_auto_answer_enabled !== 'true' ||
      !conv ||
      conv.is_unanswered !== 1 ||
      conv.ai_mode === 'manual'
    ) {
      this.cancelAutoAnswer(jid);
      return;
    }

    const existingTimer = this.autoAnswerTimers.get(jid);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.autoAnswerTimers.delete(jid);
    }

    const delayMs = this.getAutoAnswerDelayMs(settings);
    const delaySeconds = Math.max(1, Math.round(delayMs / 1000));
    const triggerAt = Date.now() + delayMs;
    this.setAutoAnswerState({
      jid,
      status: reason === 'supervisor_pause' ? 'paused_by_supervisor' : 'scheduled',
      triggerAt,
      pausedUntil: reason === 'supervisor_pause' ? triggerAt : null,
      delaySeconds,
    });

    const timer = setTimeout(() => {
      this.autoAnswerTimers.delete(jid);
      this.processPendingTurn(jid, { fromAutoAnswerTimeout: true }).catch(() => {
        this.cancelAutoAnswer(jid);
      });
    }, delayMs);
    this.autoAnswerTimers.set(jid, timer);
  }

  registerSupervisorActivity(jid: string): AiAutoAnswerChatState {
    this.supervisorActivityAt.set(jid, Date.now());
    const settings = this.repo.getSettings();
    const conv = this.repo.getConversation(jid);
    if (
      settings.ai_enabled === 'true' &&
      settings.ai_auto_answer_enabled === 'true' &&
      conv &&
      conv.is_unanswered === 1 &&
      conv.ai_mode !== 'manual'
    ) {
      this.scheduleAutoAnswer(jid, 'supervisor_pause');
    }
    return this.getAutoAnswerState(jid);
  }

  onGlobalAutoAnswerConfigChanged() {
    const settings = this.repo.getSettings();
    if (settings.ai_enabled !== 'true' || settings.ai_auto_answer_enabled !== 'true') {
      const activeJids = new Set<string>([
        ...this.autoAnswerTimers.keys(),
        ...this.autoAnswerStates.keys(),
      ]);
      for (const jid of activeJids) {
        this.cancelAutoAnswer(jid);
      }
    }
  }

  private emit(event: string, payload: unknown) {
    if (this.io) {
      this.io.emit(event, payload);
    }
  }

  private resolveReplyQuote(jid: string, replyToMessageId?: string | null): {
    dbFields: {
      quoted_message_id: string | null;
      quoted_wa_message_id: string | null;
      quoted_sender: MessageSender | null;
      quoted_content: string | null;
    };
    waQuoted?: WhatsAppQuotedRef;
  } {
    const cleanId = replyToMessageId?.trim();
    if (!cleanId) {
      return {
        dbFields: {
          quoted_message_id: null,
          quoted_wa_message_id: null,
          quoted_sender: null,
          quoted_content: null,
        },
      };
    }
    const target = this.repo.getMessageById(cleanId);
    if (!target || target.conversation_jid !== jid || target.deleted_at) {
      return {
        dbFields: {
          quoted_message_id: null,
          quoted_wa_message_id: null,
          quoted_sender: null,
          quoted_content: null,
        },
      };
    }
    const snippet = target.content.trim().slice(0, 240);
    return {
      dbFields: {
        quoted_message_id: target.id,
        quoted_wa_message_id: target.wa_message_id ?? null,
        quoted_sender: target.sender,
        quoted_content: snippet,
      },
      waQuoted: target.wa_message_id
        ? {
            waMessageId: target.wa_message_id,
            fromMe: target.sender !== 'customer',
            content: snippet,
          }
        : undefined,
    };
  }

  private resolveInboundQuote(
    jid: string,
    quotedWaMessageId?: string | null,
    quotedSender?: MessageSender | null,
    quotedContent?: string | null,
  ) {
    if (!quotedWaMessageId && !quotedContent) {
      return {
        quoted_message_id: null,
        quoted_wa_message_id: null,
        quoted_sender: null,
        quoted_content: null,
      };
    }
    const localTarget = quotedWaMessageId
      ? this.repo.findMessageByWaId(quotedWaMessageId, jid)
      : null;
    return {
      quoted_message_id: localTarget?.id ?? null,
      quoted_wa_message_id: quotedWaMessageId ?? localTarget?.wa_message_id ?? null,
      quoted_sender: localTarget?.sender ?? quotedSender ?? null,
      quoted_content: (quotedContent || localTarget?.content || '').trim().slice(0, 240) || null,
    };
  }

  async handleIncomingMessage(input: {
    jid: string;
    phone: string;
    name: string;
    text: string;
    waMessageId?: string | null;
    mediaType?: MediaType | null;
    mediaName?: string | null;
    mediaMime?: string | null;
    mediaLocalPath?: string | null;
    quotedWaMessageId?: string | null;
    quotedSender?: MessageSender | null;
    quotedContent?: string | null;
    isSimulated?: boolean;
    immediate?: boolean;
  }): Promise<{ conversation: Conversation; message: ChatMessage }> {
    const settings = this.repo.getSettings();
    const now = Date.now();

    const conversation = this.repo.upsertConversationOnIncoming({
      jid: input.jid,
      phone: input.phone,
      name: input.name,
      isSimulated: input.isSimulated,
      messageText: input.text,
      timestamp: now,
      defaultAiMode: settings.default_ai_mode || 'hybrid',
    });

    const quoteFields = this.resolveInboundQuote(
      input.jid,
      input.quotedWaMessageId,
      input.quotedSender,
      input.quotedContent,
    );

    const message = this.repo.insertMessage({
      wa_message_id: input.waMessageId ?? null,
      conversation_jid: input.jid,
      sender: 'customer',
      content: input.text,
      media_type: input.mediaType ?? null,
      media_name: input.mediaName ?? null,
      media_mime: input.mediaMime ?? null,
      media_local_path: input.mediaLocalPath ?? null,
      ...quoteFields,
      created_at: now,
    });

    this.emit('message:new', { jid: input.jid, message });
    this.emit('chat:updated', { conversation: this.repo.getConversation(input.jid) });

    if (input.immediate) {
      await this.processPendingTurn(input.jid, {
        fromAutoAnswerTimeout: settings.ai_auto_answer_enabled === 'true',
      });
    } else {
      this.scheduleDebounce(input.jid, Number(settings.debounce_ms) || 2500);
      if (settings.ai_enabled === 'true' && settings.ai_auto_answer_enabled === 'true') {
        const lastSupActivity = this.supervisorActivityAt.get(input.jid) || 0;
        const reason = Date.now() - lastSupActivity < 5000 ? 'supervisor_pause' : 'incoming';
        this.scheduleAutoAnswer(input.jid, reason);
      }
    }

    return {
      conversation: this.repo.getConversation(input.jid)!,
      message,
    };
  }

  private scheduleDebounce(jid: string, delayMs: number) {
    const existing = this.debounceTimers.get(jid);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(jid);
      this.processPendingTurn(jid).catch(() => {
        // Error handled inside processPendingTurn
      });
    }, Math.max(0, delayMs));
    this.debounceTimers.set(jid, timer);
  }

  async processPendingTurn(
    jid: string,
    options?: { fromAutoAnswerTimeout?: boolean },
  ): Promise<void> {
    const startedAt = Date.now();
    const isAutoAnswerTimeout = Boolean(options?.fromAutoAnswerTimeout);
    const settings = this.repo.getSettings();
    const conv = this.repo.getConversation(jid);
    if (!conv) {
      if (isAutoAnswerTimeout) this.cancelAutoAnswer(jid);
      return;
    }

    if (settings.ai_enabled !== 'true' || conv.ai_mode === 'manual') {
      if (isAutoAnswerTimeout) this.cancelAutoAnswer(jid);
      return;
    }

    if (isAutoAnswerTimeout) {
      if (settings.ai_auto_answer_enabled !== 'true' || conv.is_unanswered !== 1) {
        this.cancelAutoAnswer(jid);
        return;
      }
      if (this.autoAnswerInFlight.has(jid)) {
        return;
      }
      this.autoAnswerInFlight.add(jid);
      this.setAutoAnswerState({
        jid,
        status: 'generating',
        triggerAt: null,
        pausedUntil: null,
        delaySeconds: Math.max(1, Math.round(this.getAutoAnswerDelayMs(settings) / 1000)),
      });
    }

    try {
      const history = this.repo.listMessages(jid, 20);
      const lastCustomerMsgs = [];
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].sender === 'customer') {
          lastCustomerMsgs.unshift(history[i].content);
        } else {
          break;
        }
      }
      const queryText = lastCustomerMsgs.join('\n') || conv.last_message_text;

      const persona =
        (conv.persona_id ? this.repo.getPersona(conv.persona_id) : null) ||
        this.repo.getDefaultPersona();

      const [ragChunks, fewShotSamples] = await Promise.all([
        this.rag.searchKnowledge(queryText, 5),
        this.trainer.retrieveFewShotSamples(persona?.id, queryText, 3),
      ]);

      const availableTags = this.repo.listTags().map((t) => t.name);

      const aiResult = await this.llm.generateSalesReplyAndClassify({
        conversation: conv,
        history,
        ragChunks,
        persona,
        fewShotSamples,
        availableTags,
      });

      // Update lead stage (unless locked by supervisor) & extracted profile
      this.repo.updateLeadProfile(jid, {
        lead_stage: conv.lead_stage_locked ? undefined : aiResult.leadStage,
        lead_interest: aiResult.extractedInfo.interest || conv.lead_interest,
        lead_budget: aiResult.extractedInfo.budget || conv.lead_budget,
        lead_summary: aiResult.extractedInfo.summary || conv.lead_summary,
      });
      if (aiResult.suggestedTags.length > 0) {
        const beforeTagIds = new Set(this.repo.getTagsForConversation(jid).map((t) => t.id));
        const updatedTags = this.repo.attachSuggestedTagsByName(jid, aiResult.suggestedTags);
        const addedTags = updatedTags.filter((t) => !beforeTagIds.has(t.id));
        if (addedTags.length > 0 && this.wa.syncChatLabelChangesToWhatsApp) {
          void this.wa
            .syncChatLabelChangesToWhatsApp(jid, { addedTags, removedTags: [] })
            .catch(() => {});
        }
      }

      if (isAutoAnswerTimeout) {
        // Double-check fresh state right before sending to prevent double-reply / race condition
        const latestSettings = this.repo.getSettings();
        const latestConv = this.repo.getConversation(jid);
        const lastSupActivity = this.supervisorActivityAt.get(jid) || 0;
        if (
          latestSettings.ai_enabled !== 'true' ||
          latestSettings.ai_auto_answer_enabled !== 'true' ||
          !latestConv ||
          latestConv.is_unanswered !== 1 ||
          latestConv.ai_mode === 'manual'
        ) {
          this.cancelAutoAnswer(jid);
          return;
        }
        if (lastSupActivity >= startedAt) {
          // Supervisor interacted while AI was generating -> abort send & keep paused
          this.scheduleAutoAnswer(jid, 'supervisor_pause');
          return;
        }

        if (!aiResult.needsHumanEscalation && aiResult.reply.trim()) {
          const waMsgId = await this.wa.sendMessage(jid, aiResult.reply, { simulateTyping: true });
          const sentMessage = this.repo.insertMessage({
            wa_message_id: waMsgId,
            conversation_jid: jid,
            sender: 'ai',
            content: aiResult.reply,
            rag_sources: ragChunks,
            persona_name: persona?.name || '',
          });
          this.repo.discardPendingDraftsForConversation(jid);
          this.cancelAutoAnswer(jid);
          this.emit('message:new', { jid, message: sentMessage });
          this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
          return;
        }

        // Needs human escalation or empty reply -> clear auto-answer timer and escalate cleanly
        this.cancelAutoAnswer(jid);
      }

      // If LLM failed completely (empty reply + 0 confidence), do NOT create a polluted pending draft
      if (!aiResult.reply.trim() && aiResult.confidence === 0) {
        this.repo.setNeedsSupervisor(
          jid,
          true,
          aiResult.escalationReason || 'AI belum terhubung; silakan balas manual.',
        );
        this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
        return;
      }

      // Global AI Answer OFF, waiting for timeout, OR AI requested human escalation -> save pending draft & flag supervisor
      const draft = this.repo.createDraft({
        conversation_jid: jid,
        content: aiResult.reply,
        rag_sources: ragChunks,
        few_shot_count: fewShotSamples.length,
        persona_name: persona?.name || '',
        confidence: aiResult.confidence,
        escalation_reason:
          aiResult.escalationReason ||
          (settings.ai_auto_answer_enabled !== 'true'
            ? 'AI Answer nonaktif: menunggu balasan supervisor.'
            : conv.ai_mode === 'hybrid'
              ? 'Mode Hybrid: menunggu review atau arahan supervisor.'
              : 'AI meminta eskalasi ke supervisor.'),
      });

      this.repo.setNeedsSupervisor(jid, true, draft.escalation_reason);

      this.emit('draft:new', { jid, draft });
      this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
    } finally {
      if (isAutoAnswerTimeout) {
        this.autoAnswerInFlight.delete(jid);
      }
    }
  }

  async generateDirectiveDraft(jid: string, supervisorDirective: string): Promise<DraftMessage> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');

    const history = this.repo.listMessages(jid, 20);
    const lastCustomer = [...history].reverse().find((m) => m.sender === 'customer')?.content || '';
    const queryText = `${supervisorDirective}\n${lastCustomer}`.trim();

    const persona =
      (conv.persona_id ? this.repo.getPersona(conv.persona_id) : null) ||
      this.repo.getDefaultPersona();

    const [ragChunks, fewShotSamples] = await Promise.all([
      this.rag.searchKnowledge(queryText, 5),
      this.trainer.retrieveFewShotSamples(persona?.id, queryText, 3),
    ]);

    const availableTags = this.repo.listTags().map((t) => t.name);

    const aiResult = await this.llm.generateSalesReplyAndClassify({
      conversation: conv,
      history,
      ragChunks,
      persona,
      fewShotSamples,
      availableTags,
      supervisorDirective,
    });

    if (!aiResult.reply.trim() || aiResult.reply.trim().startsWith('[Gagal panggil AI:')) {
      throw new Error(
        aiResult.escalationReason ||
          'AI tidak dapat dihubungi saat ini. Cek Pengaturan AI atau tulis balasan langsung secara manual.',
      );
    }

    const draft = this.repo.createDraft({
      conversation_jid: jid,
      content: aiResult.reply,
      directive: supervisorDirective,
      rag_sources: ragChunks,
      few_shot_count: fewShotSamples.length,
      persona_name: persona?.name || '',
      confidence: aiResult.confidence,
      escalation_reason: aiResult.escalationReason,
    });

    this.emit('draft:new', { jid, draft });
    return draft;
  }

  async sendSupervisorMessage(
    jid: string,
    content: string,
    options?: {
      senderType?: 'supervisor' | 'ai_assisted';
      directiveUsed?: string;
      ragSources?: RagSourceRef[];
      draftId?: string;
      replyToMessageId?: string;
    },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const trimmed = content.trim();
    if (!trimmed) throw new Error('Isi pesan tidak boleh kosong.');

    // Cancel pending AI auto-answer timer as supervisor is actively sending a reply
    this.supervisorActivityAt.set(jid, Date.now());
    this.cancelAutoAnswer(jid);

    const { dbFields: quoteFields, waQuoted } = this.resolveReplyQuote(
      jid,
      options?.replyToMessageId,
    );

    const waMsgId = await this.wa.sendMessage(jid, trimmed, {
      simulateTyping: false,
      quoted: waQuoted,
    });
    const persona =
      (conv.persona_id ? this.repo.getPersona(conv.persona_id) : null) ||
      this.repo.getDefaultPersona();

    const senderType = options?.senderType || (options?.directiveUsed ? 'ai_assisted' : 'supervisor');
    const message = this.repo.insertMessage({
      wa_message_id: waMsgId,
      conversation_jid: jid,
      sender: senderType,
      content: trimmed,
      directive_used: options?.directiveUsed || '',
      rag_sources: options?.ragSources || [],
      persona_name: senderType === 'ai_assisted' ? persona?.name || '' : '',
      ...quoteFields,
    });

    if (options?.draftId) {
      this.repo.markDraftStatus(options.draftId, 'approved');
    } else {
      const pending = this.repo.getLatestPendingDraft(jid);
      if (pending) this.repo.markDraftStatus(pending.id, 'approved');
    }

    const settings = this.repo.getSettings();
    if (
      settings.auto_pause_on_human_reply === 'true' &&
      senderType === 'supervisor' &&
      conv.ai_mode === 'auto'
    ) {
      this.repo.updateConversationMode(jid, { ai_mode: 'hybrid' });
    }

    const updatedConv = this.repo.getConversation(jid)!;
    this.emit('message:new', { jid, message });
    this.emit('chat:updated', { conversation: updatedConv });

    return { message, conversation: updatedConv };
  }

  private async deliverSupervisorMedia(
    jid: string,
    input: {
      buffer?: Buffer;
      filePath?: string;
      size?: number;
      fileName: string;
      mimeType: string;
      mediaType: MediaType;
      caption?: string;
      mediaDriveId?: string | null;
      mediaLocalPath?: string | null;
      replyToMessageId?: string;
    },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    if (!this.wa.sendMediaMessage) {
      throw new Error('Gateway WhatsApp tidak mendukung pengiriman media.');
    }

    this.supervisorActivityAt.set(jid, Date.now());
    this.cancelAutoAnswer(jid);

    const { dbFields: quoteFields, waQuoted } = this.resolveReplyQuote(jid, input.replyToMessageId);
    const trimmedCaption = input.caption?.trim() || '';
    const waMsgId = await this.wa.sendMediaMessage(jid, {
      buffer: input.buffer,
      filePath: input.filePath,
      size: input.size ?? input.buffer?.byteLength,
      fileName: input.fileName,
      mimeType: input.mimeType,
      caption: trimmedCaption || undefined,
      quoted: waQuoted,
    });

    const labelMap: Record<MediaType, string> = {
      image: 'Gambar',
      video: 'Video',
      audio: 'Pesan Suara',
      pdf: 'PDF',
      document: 'Dokumen',
    };
    const displayContent = trimmedCaption || `[${labelMap[input.mediaType]}] ${input.fileName}`;

    const message = this.repo.insertMessage({
      wa_message_id: waMsgId,
      conversation_jid: jid,
      sender: 'supervisor',
      content: displayContent,
      media_type: input.mediaType,
      media_name: input.fileName,
      media_mime: input.mimeType,
      media_drive_id: input.mediaDriveId ?? null,
      media_local_path: input.mediaLocalPath ?? null,
      ...quoteFields,
    });

    const settings = this.repo.getSettings();
    if (settings.auto_pause_on_human_reply === 'true' && conv.ai_mode === 'auto') {
      this.repo.updateConversationMode(jid, { ai_mode: 'hybrid' });
    }

    const updatedConv = this.repo.getConversation(jid)!;
    this.emit('message:new', { jid, message });
    this.emit('chat:updated', { conversation: updatedConv });

    return { message, conversation: updatedConv };
  }

  async sendDriveMediaMessage(
    jid: string,
    input: { fileId: string; caption?: string; replyToMessageId?: string },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    if (!this.gdrive) throw new Error('Layanan Google Drive belum tersedia.');
    if (!this.wa.sendMediaMessage) {
      throw new Error('Gateway WhatsApp tidak mendukung pengiriman media.');
    }

    const meta = await this.gdrive.getFileMetadata(input.fileId);
    if (meta.mimeType === 'application/vnd.google-apps.folder') {
      throw new Error('Tidak dapat mengirim folder. Silakan pilih file media.');
    }

    const maxBytes = 50 * 1024 * 1024;
    if (meta.size && Number(meta.size) > maxBytes) {
      throw new Error('Ukuran file melebihi batas 50 MB untuk dikirim via WhatsApp.');
    }

    let buffer: Buffer;
    let fileName = meta.name || 'file';
    let mimeType = meta.mimeType || 'application/octet-stream';

    if (mimeType === GOOGLE_DOC_MIME) {
      buffer = await this.gdrive.exportFile(meta.id, 'application/pdf');
      mimeType = 'application/pdf';
      if (!fileName.toLowerCase().endsWith('.pdf')) {
        fileName = `${fileName}.pdf`;
      }
    } else if (mimeType === GOOGLE_SHEET_MIME) {
      buffer = await this.gdrive.exportFile(
        meta.id,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (!/\.(xlsx|xls)$/i.test(fileName)) {
        fileName = `${fileName}.xlsx`;
      }
    } else {
      buffer = await this.gdrive.downloadFile(meta.id);
    }

    if (buffer.byteLength > maxBytes) {
      throw new Error('Ukuran file melebihi batas 50 MB untuk dikirim via WhatsApp.');
    }

    const mediaType: MediaType = classifyMediaType(mimeType, fileName);
    let savedPreviewPath: string | null = null;
    if (this.localFiles) {
      savedPreviewPath = await this.localFiles.saveChatMediaCopyAsync(fileName, buffer);
    }
    return this.deliverSupervisorMedia(jid, {
      buffer: savedPreviewPath ? undefined : buffer,
      filePath: savedPreviewPath || undefined,
      size: buffer.byteLength,
      fileName,
      mimeType,
      mediaType,
      caption: input.caption,
      mediaDriveId: meta.id,
      mediaLocalPath: savedPreviewPath,
      replyToMessageId: input.replyToMessageId,
    });
  }

  async sendLocalMediaMessage(
    jid: string,
    input: { filePath: string; caption?: string; replyToMessageId?: string },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    if (!this.localFiles) throw new Error('Layanan file lokal belum tersedia.');

    const file = this.localFiles.statFileForSend(input.filePath);
    return this.deliverSupervisorMedia(jid, {
      filePath: file.resolvedPath,
      size: file.size,
      fileName: file.fileName,
      mimeType: file.mimeType,
      mediaType: file.mediaType,
      caption: input.caption,
      mediaLocalPath: file.resolvedPath,
      replyToMessageId: input.replyToMessageId,
    });
  }

  async sendUploadedMediaMessage(
    jid: string,
    input: {
      buffer?: Buffer;
      filePath?: string;
      size?: number;
      fileName: string;
      mimeType?: string;
      caption?: string;
      replyToMessageId?: string;
    },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const maxBytes = 50 * 1024 * 1024;
    const byteSize = input.size ?? input.buffer?.byteLength ?? 0;
    if (byteSize > maxBytes) {
      throw new Error('Ukuran file melebihi batas 50 MB untuk dikirim via WhatsApp.');
    }

    const detectedMime = detectLocalMimeType(input.fileName);
    const rawMime = input.mimeType?.trim() || '';
    const mimeType =
      !rawMime || rawMime === 'application/octet-stream' ? detectedMime : rawMime;
    const mediaType: MediaType = classifyMediaType(mimeType, input.fileName);
    let savedPreviewPath: string | null = input.filePath || null;
    if (!savedPreviewPath && input.buffer && this.localFiles) {
      savedPreviewPath = await this.localFiles.saveChatMediaCopyAsync(input.fileName, input.buffer);
    }

    return this.deliverSupervisorMedia(jid, {
      buffer: savedPreviewPath ? undefined : input.buffer,
      filePath: savedPreviewPath || undefined,
      size: byteSize,
      fileName: input.fileName,
      mimeType,
      mediaType,
      caption: input.caption,
      mediaLocalPath: savedPreviewPath,
      replyToMessageId: input.replyToMessageId,
    });
  }

  handleExternalHumanEcho(
    jid: string,
    waMessageId: string | null,
    text: string,
    media?: {
      mediaType?: MediaType | null;
      mediaName?: string | null;
      mediaMime?: string | null;
      mediaLocalPath?: string | null;
      quotedWaMessageId?: string | null;
      quotedSender?: MessageSender | null;
      quotedContent?: string | null;
    },
  ) {
    if (waMessageId && this.repo.hasMessageWithWaId(waMessageId)) {
      return;
    }
    const settings = this.repo.getSettings();
    const linked = isLidJid(jid) ? this.repo.resolveLinkedPhoneByLid(jid) : null;
    const phone =
      linked?.phone || tryNormalizeWhatsAppPhone(jid.split('@')[0]) || jid.split('@')[0];
    const saved =
      this.repo.getContact(jid) || (linked ? this.repo.getContact(linked.pnJid) : null);

    const conv = this.repo.upsertConversationOnOutgoingEcho({
      jid,
      phone,
      name: saved?.full_name || phone,
      messageText: text,
      timestamp: Date.now(),
      defaultAiMode: settings.default_ai_mode || 'hybrid',
    });
    const targetJid = conv.jid;

    // Cancel pending AI debounce/auto-answer and discard stale pending drafts since human replied via WA Web / phone
    const pendingTimer = this.debounceTimers.get(targetJid) || this.debounceTimers.get(jid);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.debounceTimers.delete(targetJid);
      this.debounceTimers.delete(jid);
    }
    this.cancelAutoAnswer(targetJid);
    if (targetJid !== jid) {
      this.cancelAutoAnswer(jid);
    }
    this.repo.discardPendingDraftsForConversation(targetJid);

    const quoteFields = this.resolveInboundQuote(
      targetJid,
      media?.quotedWaMessageId,
      media?.quotedSender,
      media?.quotedContent,
    );

    const message = this.repo.insertMessage({
      wa_message_id: waMessageId,
      conversation_jid: targetJid,
      sender: 'supervisor',
      content: text,
      media_type: media?.mediaType ?? null,
      media_name: media?.mediaName ?? null,
      media_mime: media?.mediaMime ?? null,
      media_local_path: media?.mediaLocalPath ?? null,
      ...quoteFields,
    });
    if (settings.auto_pause_on_human_reply === 'true' && conv.ai_mode === 'auto') {
      this.repo.updateConversationMode(targetJid, { ai_mode: 'hybrid' });
    }
    this.emit('message:new', { jid: targetJid, message });
    this.emit('chat:updated', { conversation: this.repo.getConversation(targetJid) });
  }

  async editSupervisorMessage(
    jid: string,
    messageId: string,
    newContent: string,
  ): Promise<{ message: ChatMessage; conversation: Conversation; waSynced: boolean }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const msg = this.repo.getMessageById(messageId);
    if (!msg || msg.conversation_jid !== jid) {
      throw new Error('Pesan tidak ditemukan pada percakapan ini.');
    }
    if (msg.sender === 'customer') {
      throw new Error('Pesan dari customer tidak dapat diedit.');
    }
    if (msg.deleted_at) {
      throw new Error('Pesan yang sudah dihapus tidak dapat diedit.');
    }
    if (msg.media_type) {
      throw new Error('Edit hanya didukung untuk pesan teks.');
    }
    const trimmed = newContent.trim();
    if (!trimmed) {
      throw new Error('Isi pesan tidak boleh kosong.');
    }

    const isSimulated = conv.is_simulated === 1 || jid.endsWith('@sim.local');
    if (!isSimulated && Date.now() - msg.created_at > WHATSAPP_EDIT_WINDOW_MS) {
      throw new Error(
        'Batas waktu edit pesan WhatsApp (15 menit) telah terlewati. Anda tetap bisa menghapus pesan ini.',
      );
    }

    let waSynced = false;
    if (!isSimulated && msg.wa_message_id && this.wa.editMessage) {
      await this.wa.editMessage(jid, msg.wa_message_id, trimmed);
      waSynced = true;
    }

    const updatedMsg = this.repo.updateMessageContent(messageId, trimmed);
    if (!updatedMsg) throw new Error('Gagal memperbarui pesan.');
    const updatedConv = this.repo.getConversation(jid)!;
    this.emit('message:updated', { jid, message: updatedMsg });
    this.emit('chat:updated', { conversation: updatedConv });
    return { message: updatedMsg, conversation: updatedConv, waSynced };
  }

  async deleteConversationMessage(
    jid: string,
    messageId: string,
    scope: 'everyone' | 'local' = 'everyone',
  ): Promise<{
    ok: true;
    scope: 'everyone' | 'local';
    message: ChatMessage | null;
    conversation: Conversation;
    waSynced: boolean;
  }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const msg = this.repo.getMessageById(messageId);
    if (!msg || msg.conversation_jid !== jid) {
      throw new Error('Pesan tidak ditemukan pada percakapan ini.');
    }

    if (scope === 'everyone') {
      if (msg.sender === 'customer') {
        throw new Error(
          'Pesan customer tidak dapat ditarik untuk semua orang. Gunakan "Hapus di WA-Gemini Saja".',
        );
      }
      if (msg.deleted_at) {
        throw new Error('Pesan ini sudah dihapus untuk semua orang.');
      }

      const isSimulated = conv.is_simulated === 1 || jid.endsWith('@sim.local');
      let waSynced = false;
      if (!isSimulated && msg.wa_message_id && this.wa.revokeMessage) {
        await this.wa.revokeMessage(jid, msg.wa_message_id);
        waSynced = true;
      }

      const revokedMsg = this.repo.markMessageRevoked(messageId);
      const updatedConv = this.repo.getConversation(jid)!;
      if (revokedMsg) {
        this.emit('message:updated', { jid, message: revokedMsg });
      }
      this.emit('chat:updated', { conversation: updatedConv });
      return {
        ok: true,
        scope: 'everyone',
        message: revokedMsg,
        conversation: updatedConv,
        waSynced,
      };
    }

    this.repo.deleteMessageLocally(messageId);
    const updatedConv = this.repo.getConversation(jid)!;
    this.emit('message:deleted', { jid, messageId });
    this.emit('chat:updated', { conversation: updatedConv });
    return {
      ok: true,
      scope: 'local',
      message: null,
      conversation: updatedConv,
      waSynced: false,
    };
  }

  handleExternalMessageEdit(jid: string, targetWaMessageId: string, newText: string): boolean {
    const cleanText = newText.trim();
    if (!targetWaMessageId || !cleanText) return false;
    const existing = this.repo.findMessageByWaId(targetWaMessageId, jid);
    if (!existing || existing.deleted_at) return false;
    const updatedMsg = this.repo.updateMessageContent(existing.id, cleanText);
    if (!updatedMsg) return false;
    const updatedConv = this.repo.getConversation(existing.conversation_jid);
    this.emit('message:updated', { jid: existing.conversation_jid, message: updatedMsg });
    if (updatedConv) {
      this.emit('chat:updated', { conversation: updatedConv });
    }
    return true;
  }

  handleExternalMessageRevoke(jid: string, targetWaMessageId: string): boolean {
    if (!targetWaMessageId) return false;
    const existing = this.repo.findMessageByWaId(targetWaMessageId, jid);
    if (!existing || existing.deleted_at) return false;
    const revokedMsg = this.repo.markMessageRevoked(existing.id);
    if (!revokedMsg) return false;
    const updatedConv = this.repo.getConversation(existing.conversation_jid);
    this.emit('message:updated', { jid: existing.conversation_jid, message: revokedMsg });
    if (updatedConv) {
      this.emit('chat:updated', { conversation: updatedConv });
    }
    return true;
  }

  updateMode(jid: string, patch: { ai_mode?: AiMode; persistent_directive?: string; persona_id?: string | null }) {
    const updated = this.repo.updateConversationMode(jid, patch);
    if (updated?.ai_mode === 'manual') {
      this.cancelAutoAnswer(jid);
    }
    if (updated) this.emit('chat:updated', { conversation: updated });
    return updated;
  }

  clearAllTimers() {
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    for (const timer of this.autoAnswerTimers.values()) {
      clearTimeout(timer);
    }
    this.autoAnswerTimers.clear();
    this.autoAnswerStates.clear();
  }
}
