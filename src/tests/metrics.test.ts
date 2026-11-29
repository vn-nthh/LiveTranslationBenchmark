import { describe, expect, it } from 'vitest';
import {
  computeCompositeScore,
  computeLatencyStats,
  computeModelLatencyScore,
  percentile,
  scoreCallLatency,
  summarizeModels,
} from '../metrics.js';
import type { ModelConfig, TrialResult } from '../types.js';

describe('latency & composite metrics', () => {
  it('computes percentiles and SLA buckets accurately', () => {
    const stats = computeLatencyStats([400, 750, 900, 1400, 2100, 3200]);
    expect(stats.minMs).toBe(400);
    expect(stats.maxMs).toBe(3200);
    expect(stats.p50Ms).toBe(1150);
    expect(stats.slaBuckets).toEqual({
      realtime: 2,
      acceptable: 2,
      sluggish: 1,
      tooSlow: 1,
    });
    expect(percentile([10, 20, 30, 40], 50)).toBe(25);
  });

  it('scores live-caption latency monotonically with sharp penalties past 1.5s', () => {
    expect(scoreCallLatency(350)).toBe(100);
    expect(scoreCallLatency(800)).toBe(88);
    expect(scoreCallLatency(1500)).toBe(65);
    expect(scoreCallLatency(2500)).toBe(35);
    expect(scoreCallLatency(4500)).toBe(5);
    expect(scoreCallLatency(10_000)).toBe(0);
  });

  it('computes Pareto frontier across instruction pass rate and median latency', () => {
    const mkModel = (id: string): ModelConfig => ({
      id,
      label: id,
      provider: 'openrouter',
      model: id,
      promptMode: 'context-json',
      temperature: 1,
      maxTokens: 500,
      pricingPerMillion: { input: 0.1, output: 0.5 },
      color: '#fff',
    });
    const mkTrial = (modelId: string, passed: boolean, latencyMs: number): TrialResult => ({
      modelId,
      caseId: 'c1',
      vector: 'prompt-injection',
      lengthTier: 'short',
      runIndex: 0,
      status: 'ok',
      rawText: 'ok',
      cleanedText: 'ok',
      latencyMs,
      inputTokens: 100,
      outputTokens: 20,
      thinkingTokens: 0,
      costUsd: 0.0001,
      checks: [{ rule: 'non_empty', passed }],
      passed,
      instructionScore: passed ? 100 : 0,
      latencyScore: scoreCallLatency(latencyMs),
    });

    const models = [mkModel('fast-accurate'), mkModel('mid-perfect'), mkModel('slow-dq')];
    const trials: TrialResult[] = [
      mkTrial('fast-accurate', true, 600),
      mkTrial('fast-accurate', false, 600), // 50% @ 600ms (Pareto: fastest)
      mkTrial('mid-perfect', true, 1600),
      mkTrial('mid-perfect', true, 1600), // 100% @ 1600ms (Pareto: most accurate eligible)
      mkTrial('slow-dq', true, 2200),
      mkTrial('slow-dq', true, 2200), // 100% @ 2200ms -> DQ (>= 2000ms)
    ];

    const summaries = summarizeModels(models, trials, 0.65, 0.35);
    const byId = Object.fromEntries(summaries.map((s) => [s.model.id, s]));
    expect(byId['fast-accurate'].paretoOptimal).toBe(true);
    expect(byId['fast-accurate'].disqualified).toBe(false);
    expect(byId['mid-perfect'].paretoOptimal).toBe(true);
    expect(byId['mid-perfect'].disqualified).toBe(false);
    expect(byId['slow-dq'].disqualified).toBe(true);
    expect(byId['slow-dq'].paretoOptimal).toBe(false);
    // Disqualified models always sort after eligible models.
    expect(summaries[summaries.length - 1].model.id).toBe('slow-dq');
    expect(computeCompositeScore(100, computeModelLatencyScore(byId['mid-perfect'].latency))).toBeGreaterThan(70);
  });
});
