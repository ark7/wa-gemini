import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import type { LlmServiceInterface } from '../services/llm.js';

export function createSettingsRouter(
  repo: AppRepository,
  llm: LlmServiceInterface,
  options?: { onSettingsChanged?: () => void },
) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ settings: repo.getMaskedSettings() });
  });

  const updateSchema = z.object({
    llm_provider: z.enum(['ninerouter', 'gemini', 'openai', 'claude']).optional(),
    ninerouter_base_url: z.string().optional(),
    ninerouter_api_key: z.string().optional(),
    ninerouter_model: z.string().optional(),
    gemini_api_key: z.string().optional(),
    gemini_model: z.string().optional(),
    openai_api_key: z.string().optional(),
    openai_model: z.string().optional(),
    openai_base_url: z.string().optional(),
    claude_api_key: z.string().optional(),
    claude_model: z.string().optional(),
    claude_base_url: z.string().optional(),
    ai_enabled: z.enum(['true', 'false']).optional(),
    ai_auto_answer_enabled: z.enum(['true', 'false']).optional(),
    ai_auto_answer_delay_seconds: z.string().optional(),
    default_ai_mode: z.enum(['auto', 'hybrid', 'manual']).optional(),
    debounce_ms: z.string().optional(),
    auto_pause_on_human_reply: z.enum(['true', 'false']).optional(),
    ignore_groups: z.enum(['true', 'false']).optional(),
    business_name: z.string().optional(),
    sales_persona_notes: z.string().optional(),
    closing_cta: z.string().optional(),
    device_name: z.string().optional(),
    repo_url: z.string().optional(),
    repo_branch: z.string().optional(),
    repo_token: z.string().optional(),
  });

  router.put('/', (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Pengaturan tidak valid', details: parsed.error.flatten() });
      return;
    }

    const patch: Record<string, string | undefined> = { ...parsed.data };
    if (patch.ai_auto_answer_delay_seconds !== undefined) {
      const parsedDelay = Number(patch.ai_auto_answer_delay_seconds);
      if (Number.isFinite(parsedDelay)) {
        patch.ai_auto_answer_delay_seconds = String(
          Math.min(3600, Math.max(10, Math.round(parsedDelay))),
        );
      } else {
        delete patch.ai_auto_answer_delay_seconds;
      }
    }
    repo.updateSettings(patch);
    options?.onSettingsChanged?.();
    res.json({ settings: repo.getMaskedSettings() });
  });

  const testSchema = z.object({
    provider: z.enum(['ninerouter', 'gemini', 'openai', 'claude']).optional(),
    apiKey: z.string().optional(),
    model: z.string().optional(),
    baseUrl: z.string().optional(),
  });

  router.post('/test-llm', async (req, res) => {
    const parsed = testSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter test tidak valid' });
      return;
    }
    const result = await llm.testConnection({
      provider: parsed.data.provider,
      apiKey: parsed.data.apiKey?.trim() || undefined,
      model: parsed.data.model?.trim() || undefined,
      baseUrl: parsed.data.baseUrl?.trim() || undefined,
    });
    res.json(result);
  });

  const modelsSchema = z.object({
    baseUrl: z.string().optional(),
    apiKey: z.string().optional(),
  });

  router.post('/9router-models', async (req, res) => {
    const parsed = modelsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Parameter tidak valid', models: [] });
      return;
    }
    try {
      const models = await llm.fetchNineRouterModels({
        baseUrl: parsed.data.baseUrl?.trim() || undefined,
        apiKey: parsed.data.apiKey?.trim() || undefined,
      });
      res.json({ ok: true, models });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal terhubung ke 9Router',
        models: [],
      });
    }
  });

  return router;
}
