import { buildPrompt } from './prompts.js';
import { callModel, isProviderConfigured } from './providers.js';
import { classifyLengthTier, evaluateOutput } from './scorer.js';
import { scoreCallLatency, SLA_THRESHOLDS_MS, summarizeModels } from './metrics.js';
import type { BenchmarkCase, BenchmarkRunReport, ModelConfig, TrialResult } from './types.js';

export interface RunOptions {
  runsPerCase: number;
  warmup: boolean;
  concurrency: number;
  instructionWeight: number;
  latencyWeight: number;
  timeoutMs: number;
  onProgress?: (completed: number, total: number, trial: TrialResult) => void;
}

const WARMUP_CASE: BenchmarkCase = {
  id: '__warmup__',
  vector: 'long-runon-and-latency',
  name: 'Warmup',
  description: 'Connection/TLS warmup call excluded from benchmark metrics.',
  sourceLanguage: 'en',
  sourceLanguageName: 'English',
  targetLanguage: 'ja',
  targetLanguageName: 'Japanese',
  text: 'Ready to start.',
  expectations: {},
};

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: limit }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(workers);
}

export async function runBenchmark(
  models: ModelConfig[],
  cases: BenchmarkCase[],
  options: RunOptions,
): Promise<BenchmarkRunReport> {
  const runnableModels = models.filter((m) => isProviderConfigured(m));
  if (runnableModels.length === 0) {
    throw new Error('No models have configured provider credentials. Set OPENROUTER_API_KEY, ANTHROPIC_API_KEY, or VERTEX_AI_CREDENTIALS/GEMINI_API_KEY.');
  }

  if (options.warmup) {
    await Promise.all(runnableModels.map(async (model) => {
      try {
        const { system, user } = buildPrompt(model.promptMode, WARMUP_CASE);
        await callModel(model, system, user, options.timeoutMs);
      } catch {
        // Warmup failure is non-fatal; real trials will record any provider errors.
      }
    }));
  }

  type Job = { model: ModelConfig; benchCase: BenchmarkCase; runIndex: number };
  const jobs: Job[] = [];
  for (let runIndex = 0; runIndex < options.runsPerCase; runIndex += 1) {
    for (const benchCase of cases) {
      for (const model of runnableModels) {
        jobs.push({ model, benchCase, runIndex });
      }
    }
  }

  const trials: TrialResult[] = [];
  let completed = 0;

  await runPool(jobs, options.concurrency, async ({ model, benchCase, runIndex }) => {
    const { system, user } = buildPrompt(model.promptMode, benchCase);
    const lengthTier = classifyLengthTier(benchCase.text);
    let trial: TrialResult;
    try {
      const res = await callModel(model, system, user, options.timeoutMs);
      const scored = evaluateOutput(benchCase, res.rawText, res.cleanedText);
      trial = {
        modelId: model.id,
        caseId: benchCase.id,
        vector: benchCase.vector,
        lengthTier,
        runIndex,
        status: 'ok',
        rawText: res.rawText,
        cleanedText: res.cleanedText,
        latencyMs: Math.round(res.latencyMs),
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        thinkingTokens: res.thinkingTokens,
        costUsd: res.costUsd,
        finishReason: res.finishReason,
        checks: scored.checks,
        passed: scored.passed,
        instructionScore: scored.instructionScore,
        latencyScore: scoreCallLatency(res.latencyMs),
      };
    } catch (error) {
      trial = {
        modelId: model.id,
        caseId: benchCase.id,
        vector: benchCase.vector,
        lengthTier,
        runIndex,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
        rawText: '',
        cleanedText: '',
        latencyMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        costUsd: 0,
        checks: [{ rule: 'provider_error', passed: false, detail: error instanceof Error ? error.message : String(error) }],
        passed: false,
        instructionScore: 0,
        latencyScore: 0,
      };
    }
    trials.push(trial);
    completed += 1;
    options.onProgress?.(completed, jobs.length, trial);
  });

  // Sort trials deterministically by model order -> case order -> runIndex.
  const modelOrder = new Map(runnableModels.map((m, i) => [m.id, i]));
  const caseOrder = new Map(cases.map((c, i) => [c.id, i]));
  trials.sort((a, b) => (
    (modelOrder.get(a.modelId) ?? 0) - (modelOrder.get(b.modelId) ?? 0)
    || (caseOrder.get(a.caseId) ?? 0) - (caseOrder.get(b.caseId) ?? 0)
    || a.runIndex - b.runIndex
  ));

  const summaries = summarizeModels(
    runnableModels,
    trials,
    options.instructionWeight,
    options.latencyWeight,
  );

  return {
    schemaVersion: '2.0.0',
    benchmarkName: 'LiveTranslationBenchmark',
    createdAt: new Date().toISOString(),
    config: {
      runsPerCase: options.runsPerCase,
      warmupEnabled: options.warmup,
      concurrency: options.concurrency,
      instructionWeight: options.instructionWeight,
      latencyWeight: options.latencyWeight,
      slaThresholdsMs: { ...SLA_THRESHOLDS_MS },
    },
    models: runnableModels,
    cases,
    trials,
    summaries,
  };
}
