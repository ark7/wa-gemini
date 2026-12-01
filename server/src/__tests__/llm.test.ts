import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabase } from '../db/database.js';
import { AppRepository, maskSecret } from '../db/repositories.js';
import { extractJsonObject, LlmService, parseOpenAiCompatibleContent } from '../services/llm.js';

describe('BYOK Multi-Provider LLM Service', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('masks API keys properly without leaking full secret', () => {
    expect(maskSecret('')).toBe('');
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret('AIzaSyD1234567890abcd')).toBe('AIza...abcd');
  });

  it('extracts JSON object from markdown code fence', () => {
    const parsed = extractJsonObject<{ reply: string }>('```json\n{"reply":"Halo Kak!"}\n```');
    expect(parsed?.reply).toBe('Halo Kak!');
  });

  it('routes testConnection and embeddings gracefully for Claude-only BYOK', async () => {
    const db = createDatabase(':memory:');
    const repo = new AppRepository(db);
    repo.updateSettings({
      llm_provider: 'claude',
      claude_api_key: 'sk-ant-test-key-123456',
      claude_model: 'claude-sonnet-4-5',
      gemini_api_key: '',
      openai_api_key: '',
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        content: [{ type: 'text', text: 'Koneksi API OK.' }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const llm = new LlmService(repo);
    const res = await llm.testConnection();
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('claude');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Claude-only returns null for embedding so RAG cleanly falls back to lexical search
    const emb = await llm.embedText('harga paket pro');
    expect(emb).toBeNull();

    const masked = repo.getMaskedSettings();
    expect(masked.claude_api_key_set).toBe(true);
    expect(masked.claude_api_key_masked).toBe('sk-a...3456');
    db.close();
  });

  it('routes OpenAI ChatGPT chat & embeddings when OpenAI BYOK is active', async () => {
    const db = createDatabase(':memory:');
    const repo = new AppRepository(db);
    repo.updateSettings({
      llm_provider: 'openai',
      openai_api_key: 'sk-proj-openai-test-9999',
      openai_model: 'gpt-4o-mini',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            choices: [{ message: { content: 'Koneksi API OK.' } }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ embedding: [0.1, 0.2, 0.3] }],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const llm = new LlmService(repo);
    const testRes = await llm.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.provider).toBe('openai');

    const emb = await llm.embedText('promo hari ini');
    expect(emb).toEqual([0.1, 0.2, 0.3]);
    db.close();
  });

  it('routes 9Router OpenAI-compatible gateway without requiring API key and masks optional key', async () => {
    const db = createDatabase(':memory:');
    const repo = new AppRepository(db);
    repo.updateSettings({
      llm_provider: 'ninerouter',
      ninerouter_base_url: 'http://localhost:20128/v1',
      ninerouter_model: 'combostrike',
      ninerouter_api_key: '',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { id: 'combostrike', owned_by: 'combo' },
            { id: 'reasoningcombo', owned_by: 'combo' },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            choices: [{ message: { content: 'Koneksi API OK.' } }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Halo Kak! Paket Pro kami Rp 599rb ya, mau dibantu proses?',
                    confidence: 0.91,
                    needsHumanEscalation: false,
                    escalationReason: '',
                    leadStage: 'hot',
                    suggestedTags: ['Tanya Harga'],
                    extractedInfo: { interest: 'Paket Pro', budget: '599rb', summary: 'Tanya harga Pro' },
                  }),
                },
              },
            ],
          }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const llm = new LlmService(repo);
    const models = await llm.fetchNineRouterModels();
    expect(models).toEqual([
      { id: 'combostrike', ownedBy: 'combo' },
      { id: 'reasoningcombo', ownedBy: 'combo' },
    ]);

    const testRes = await llm.testConnection();
    expect(testRes.ok).toBe(true);
    expect(testRes.provider).toBe('ninerouter');
    expect(testRes.model).toBe('combostrike');

    const conv = repo.upsertConversationOnIncoming({
      jid: '628120001@sim.local',
      phone: '628120001',
      name: 'Sari',
      isSimulated: true,
      messageText: 'Harga paket pro berapa?',
      timestamp: Date.now(),
      defaultAiMode: 'hybrid',
    });
    const msg = repo.insertMessage({
      conversation_jid: conv.jid,
      sender: 'customer',
      content: 'Harga paket pro berapa?',
    });

    const reply = await llm.generateSalesReplyAndClassify({
      conversation: conv,
      history: [msg],
      ragChunks: [],
      persona: repo.getDefaultPersona(),
      fewShotSamples: [],
      availableTags: ['Tanya Harga'],
    });
    expect(reply.reply).toContain('Paket Pro');
    expect(reply.leadStage).toBe('hot');

    // Optional API key masking
    repo.updateSettings({ ninerouter_api_key: 'sk-9router-secret-7788' });
    const masked = repo.getMaskedSettings();
    expect(masked.ninerouter_api_key_set).toBe(true);
    expect(masked.ninerouter_api_key_masked).toBe('sk-9...7788');

    // Embedding falls back cleanly to null (lexical RAG) when no Gemini/OpenAI key is set
    expect(await llm.embedText('paket pro')).toBeNull();

    // Verify stream: false was passed to 9Router chat/completions
    const chatBody = JSON.parse(String(fetchMock.mock.calls[1][1].body));
    expect(chatBody.stream).toBe(false);
    db.close();
  });

  it('parses SSE and concatenated/trailing JSON responses from 9Router gateways cleanly', () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Halo "}}]}',
      'data: {"choices":[{"delta":{"content":"Kak!"}}]}',
      'data: [DONE]',
    ].join('\n');
    expect(parseOpenAiCompatibleContent(sse)).toBe('Halo Kak!');

    const concatenated =
      '{"choices":[{"message":{"content":"Koneksi API OK."}}]}{"usage":{"total_tokens":10}}';
    expect(parseOpenAiCompatibleContent(concatenated)).toBe('Koneksi API OK.');
  });
});
