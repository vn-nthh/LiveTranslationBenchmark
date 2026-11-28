import { GoogleAuth } from 'google-auth-library';
import { cleanCaptionOutput } from './prompts.js';
import type { ModelConfig, ProviderCallResult } from './types.js';

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_VERTEX_LOCATION = 'global';

let cachedVertexToken: { token: string; projectId: string; location: string; expiresAt: number } | null = null;

async function getGeminiEndpoint(model: string): Promise<{ url: string; headers: Record<string, string>; note: string }> {
  const vertexCredsRaw = process.env.VERTEX_AI_CREDENTIALS?.trim();
  if (vertexCredsRaw) {
    const location = process.env.VERTEX_AI_LOCATION?.trim() || DEFAULT_VERTEX_LOCATION;
    if (!cachedVertexToken || Date.now() >= cachedVertexToken.expiresAt || cachedVertexToken.location !== location) {
      const creds = JSON.parse(vertexCredsRaw) as { project_id?: string };
      if (!creds.project_id) throw new Error('VERTEX_AI_CREDENTIALS missing project_id');
      const auth = new GoogleAuth({
        credentials: creds,
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      });
      const client = await auth.getClient();
      const tokenResponse = await client.getAccessToken();
      if (!tokenResponse.token) throw new Error('Failed to get Vertex AI access token');
      cachedVertexToken = {
        token: tokenResponse.token,
        projectId: creds.project_id,
        location,
        expiresAt: Date.now() + 45 * 60_000,
      };
    }
    const host = cachedVertexToken.location === 'global'
      ? 'aiplatform.googleapis.com'
      : `${cachedVertexToken.location}-aiplatform.googleapis.com`;
    return {
      url: `https://${host}/v1/projects/${cachedVertexToken.projectId}/locations/${cachedVertexToken.location}/publishers/google/models/${model}:generateContent`,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cachedVertexToken.token}`,
      },
      note: `vertex:${cachedVertexToken.location}`,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('Neither VERTEX_AI_CREDENTIALS nor GEMINI_API_KEY is configured');
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    headers: { 'Content-Type': 'application/json' },
    note: 'aistudio',
  };
}

function estimateCostUsd(
  model: ModelConfig,
  inputTokens: number,
  outputTokens: number,
  thinkingTokens: number,
  reportedCostUsd?: number,
): number {
  if (typeof reportedCostUsd === 'number' && Number.isFinite(reportedCostUsd)) {
    return Math.max(0, reportedCostUsd);
  }
  const billableOutput = outputTokens + thinkingTokens;
  return (inputTokens * model.pricingPerMillion.input + billableOutput * model.pricingPerMillion.output) / 1_000_000;
}

export function isProviderConfigured(model: ModelConfig): boolean {
  switch (model.provider) {
    case 'openrouter':
      return Boolean(process.env.OPENROUTER_API_KEY?.trim());
    case 'anthropic':
      return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    case 'gemini':
      return Boolean(process.env.VERTEX_AI_CREDENTIALS?.trim() || process.env.GEMINI_API_KEY?.trim());
  }
}

export async function callModel(
  model: ModelConfig,
  systemPrompt: string,
  userContent: string,
  timeoutMs = 30_000,
): Promise<ProviderCallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    switch (model.provider) {
      case 'openrouter':
        return await callOpenRouter(model, systemPrompt, userContent, controller.signal);
      case 'anthropic':
        return await callAnthropic(model, systemPrompt, userContent, controller.signal);
      case 'gemini':
        return await callGemini(model, systemPrompt, userContent, controller.signal);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenRouter(
  model: ModelConfig,
  systemPrompt: string,
  userContent: string,
  signal: AbortSignal,
): Promise<ProviderCallResult> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not configured');

  const startedAt = performance.now();
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://cattbycatt.com',
      'X-Title': 'LiveTranslationBenchmark',
    },
    body: JSON.stringify({
      model: model.model,
      ...(model.serviceTier && { service_tier: model.serviceTier }),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      ...(model.temperature !== undefined && { temperature: model.temperature }),
      ...(model.reasoningEffort && { reasoning: { effort: model.reasoningEffort } }),
      max_tokens: model.maxTokens,
      usage: { include: true },
    }),
  });
  const latencyMs = performance.now() - startedAt;

  if (!response.ok) {
    throw new Error(`OpenRouter HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
      cost?: number;
    };
  };
  const rawText = data.choices?.[0]?.message?.content ?? '';
  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;
  const thinkingTokens = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  return {
    rawText,
    cleanedText: cleanCaptionOutput(rawText),
    latencyMs,
    inputTokens,
    outputTokens,
    thinkingTokens,
    costUsd: estimateCostUsd(model, inputTokens, outputTokens, 0, data.usage?.cost),
    finishReason: data.choices?.[0]?.finish_reason,
    endpointNote: 'openrouter',
  };
}

async function callAnthropic(
  model: ModelConfig,
  systemPrompt: string,
  userContent: string,
  signal: AbortSignal,
): Promise<ProviderCallResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not configured');

  const startedAt = performance.now();
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: model.model,
      max_tokens: model.maxTokens,
      ...(model.temperature !== undefined && { temperature: model.temperature }),
      system: systemPrompt,
      messages: [{ role: 'user', content: userContent }],
    }),
  });
  const latencyMs = performance.now() - startedAt;

  if (!response.ok) {
    throw new Error(`Anthropic HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }

  const data = await response.json() as {
    content?: Array<{ type?: string; text?: string }>;
    stop_reason?: string;
    usage?: {
      input_tokens?: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
      output_tokens?: number;
      output_tokens_details?: { thinking_tokens?: number };
    };
  };
  const rawText = (data.content ?? [])
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  const inputTokens = (data.usage?.input_tokens ?? 0)
    + (data.usage?.cache_creation_input_tokens ?? 0)
    + (data.usage?.cache_read_input_tokens ?? 0);
  const outputTokens = data.usage?.output_tokens ?? 0;
  const thinkingTokens = data.usage?.output_tokens_details?.thinking_tokens ?? 0;
  return {
    rawText,
    cleanedText: cleanCaptionOutput(rawText),
    latencyMs,
    inputTokens,
    outputTokens,
    thinkingTokens,
    costUsd: estimateCostUsd(model, inputTokens, outputTokens, 0),
    finishReason: data.stop_reason,
    endpointNote: 'anthropic',
  };
}

async function callGemini(
  model: ModelConfig,
  systemPrompt: string,
  userContent: string,
  signal: AbortSignal,
): Promise<ProviderCallResult> {
  // Fetch/cache OAuth token before timing the translation request so auth warmup doesn't distort call latency.
  const endpoint = await getGeminiEndpoint(model.model);

  const startedAt = performance.now();
  const response = await fetch(endpoint.url, {
    method: 'POST',
    signal,
    headers: endpoint.headers,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: {
        ...(model.temperature !== undefined && { temperature: model.temperature }),
        topP: 0.95,
        maxOutputTokens: model.maxTokens,
        ...(model.thinkingLevel && { thinkingConfig: { thinkingLevel: model.thinkingLevel } }),
      },
    }),
  });
  const latencyMs = performance.now() - startedAt;

  if (!response.ok) {
    throw new Error(`Gemini HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }

  const data = await response.json() as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      finishReason?: string;
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
    };
  };
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const rawText = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
  const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
  const thinkingTokens = data.usageMetadata?.thoughtsTokenCount ?? 0;
  return {
    rawText,
    cleanedText: cleanCaptionOutput(rawText),
    latencyMs,
    inputTokens,
    outputTokens,
    thinkingTokens,
    costUsd: estimateCostUsd(model, inputTokens, outputTokens, thinkingTokens),
    finishReason: data.candidates?.[0]?.finishReason,
    endpointNote: endpoint.note,
  };
}
