import type { Server as SocketServer } from 'socket.io';
import { AppRepository } from '../db/repositories.js';
import type { AiMode, ChatMessage, Conversation, DraftMessage, MediaType, RagSourceRef, Tag } from '../types.js';
import {
  GOOGLE_DOC_MIME,
  GOOGLE_SHEET_MIME,
} from './fileViewer.js';
import { classifyMediaType, type GoogleDriveService } from './gdrive.js';
import type { LlmServiceInterface } from './llm.js';
import { detectLocalMimeType, type LocalFilesService } from './localFiles.js';
import type { RagService } from './rag.js';
import type { TrainerService } from './trainer.js';

export interface WhatsAppGatewayInterface {
  sendMessage(jid: string, text: string, options?: { simulateTyping?: boolean }): Promise<string | null>;
  sendMediaMessage?(
    jid: string,
    input: {
      buffer: Buffer;
      fileName: string;
      mimeType: string;
      caption?: string;
    },
  ): Promise<string | null>;
  syncChatLabelChangesToWhatsApp?(
    jid: string,
    diff: { addedTags: Tag[]; removedTags: Tag[] },
  ): Promise<unknown>;
}

export class OrchestratorService {
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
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

  private emit(event: string, payload: unknown) {
    if (this.io) {
      this.io.emit(event, payload);
    }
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

    const message = this.repo.insertMessage({
      wa_message_id: input.waMessageId ?? null,
      conversation_jid: input.jid,
      sender: 'customer',
      content: input.text,
      media_type: input.mediaType ?? null,
      media_name: input.mediaName ?? null,
      media_mime: input.mediaMime ?? null,
      media_local_path: input.mediaLocalPath ?? null,
      created_at: now,
    });

    this.emit('message:new', { jid: input.jid, message });
    this.emit('chat:updated', { conversation: this.repo.getConversation(input.jid) });

    if (input.immediate) {
      await this.processPendingTurn(input.jid);
    } else {
      this.scheduleDebounce(input.jid, Number(settings.debounce_ms) || 2500);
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

  async processPendingTurn(jid: string): Promise<void> {
    const settings = this.repo.getSettings();
    const conv = this.repo.getConversation(jid);
    if (!conv) return;

    if (settings.ai_enabled !== 'true' || conv.ai_mode === 'manual') {
      return;
    }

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

    if (conv.ai_mode === 'auto' && !aiResult.needsHumanEscalation && aiResult.reply.trim()) {
      const waMsgId = await this.wa.sendMessage(jid, aiResult.reply, { simulateTyping: true });
      const sentMessage = this.repo.insertMessage({
        wa_message_id: waMsgId,
        conversation_jid: jid,
        sender: 'ai',
        content: aiResult.reply,
        rag_sources: ragChunks,
        persona_name: persona?.name || '',
      });
      this.emit('message:new', { jid, message: sentMessage });
      this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
      return;
    }

    // Hybrid mode OR Auto mode requiring human escalation -> save pending draft & flag supervisor
    const draft = this.repo.createDraft({
      conversation_jid: jid,
      content: aiResult.reply,
      rag_sources: ragChunks,
      few_shot_count: fewShotSamples.length,
      persona_name: persona?.name || '',
      confidence: aiResult.confidence,
      escalation_reason:
        aiResult.escalationReason ||
        (conv.ai_mode === 'hybrid'
          ? 'Mode Hybrid: menunggu review atau arahan supervisor.'
          : 'AI meminta eskalasi ke supervisor.'),
    });

    this.repo.setNeedsSupervisor(
      jid,
      true,
      draft.escalation_reason,
    );

    this.emit('draft:new', { jid, draft });
    this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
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
    },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const trimmed = content.trim();
    if (!trimmed) throw new Error('Isi pesan tidak boleh kosong.');

    const waMsgId = await this.wa.sendMessage(jid, trimmed, { simulateTyping: false });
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
      buffer: Buffer;
      fileName: string;
      mimeType: string;
      mediaType: MediaType;
      caption?: string;
      mediaDriveId?: string | null;
      mediaLocalPath?: string | null;
    },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    if (!this.wa.sendMediaMessage) {
      throw new Error('Gateway WhatsApp tidak mendukung pengiriman media.');
    }

    const trimmedCaption = input.caption?.trim() || '';
    const waMsgId = await this.wa.sendMediaMessage(jid, {
      buffer: input.buffer,
      fileName: input.fileName,
      mimeType: input.mimeType,
      caption: trimmedCaption || undefined,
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
    input: { fileId: string; caption?: string },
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
    return this.deliverSupervisorMedia(jid, {
      buffer,
      fileName,
      mimeType,
      mediaType,
      caption: input.caption,
      mediaDriveId: meta.id,
    });
  }

  async sendLocalMediaMessage(
    jid: string,
    input: { filePath: string; caption?: string },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    if (!this.localFiles) throw new Error('Layanan file lokal belum tersedia.');

    const file = this.localFiles.readFileForSend(input.filePath);
    return this.deliverSupervisorMedia(jid, {
      buffer: file.buffer,
      fileName: file.fileName,
      mimeType: file.mimeType,
      mediaType: file.mediaType,
      caption: input.caption,
      mediaLocalPath: file.resolvedPath,
    });
  }

  async sendUploadedMediaMessage(
    jid: string,
    input: { buffer: Buffer; fileName: string; mimeType?: string; caption?: string },
  ): Promise<{ message: ChatMessage; conversation: Conversation }> {
    const conv = this.repo.getConversation(jid);
    if (!conv) throw new Error('Percakapan tidak ditemukan.');
    const maxBytes = 50 * 1024 * 1024;
    if (input.buffer.byteLength > maxBytes) {
      throw new Error('Ukuran file melebihi batas 50 MB untuk dikirim via WhatsApp.');
    }

    const mimeType = input.mimeType?.trim() || detectLocalMimeType(input.fileName);
    const mediaType: MediaType = classifyMediaType(mimeType, input.fileName);
    let savedPreviewPath: string | null = null;
    if (this.localFiles) {
      savedPreviewPath = this.localFiles.saveChatMediaCopy(input.fileName, input.buffer);
    }

    return this.deliverSupervisorMedia(jid, {
      buffer: input.buffer,
      fileName: input.fileName,
      mimeType,
      mediaType,
      caption: input.caption,
      mediaLocalPath: savedPreviewPath,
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
    },
  ) {
    const conv = this.repo.getConversation(jid);
    if (!conv) return;
    const message = this.repo.insertMessage({
      wa_message_id: waMessageId,
      conversation_jid: jid,
      sender: 'supervisor',
      content: text,
      media_type: media?.mediaType ?? null,
      media_name: media?.mediaName ?? null,
      media_mime: media?.mediaMime ?? null,
      media_local_path: media?.mediaLocalPath ?? null,
    });
    const settings = this.repo.getSettings();
    if (settings.auto_pause_on_human_reply === 'true' && conv.ai_mode === 'auto') {
      this.repo.updateConversationMode(jid, { ai_mode: 'hybrid' });
    }
    this.emit('message:new', { jid, message });
    this.emit('chat:updated', { conversation: this.repo.getConversation(jid) });
  }

  updateMode(jid: string, patch: { ai_mode?: AiMode; persistent_directive?: string; persona_id?: string | null }) {
    const updated = this.repo.updateConversationMode(jid, patch);
    if (updated) this.emit('chat:updated', { conversation: updated });
    return updated;
  }

  clearAllTimers() {
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }
}
