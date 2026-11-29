import { summarizeModelNaturalness } from './naturalness.js';
import type {
  BenchmarkCase,
  BenchmarkVector,
  LatencyStats,
  LengthTier,
  LengthTierSummary,
  ModelConfig,
  ModelSummary,
  TrialResult,
  VectorSummary,
} from './types.js';

export const ALL_VECTORS: BenchmarkVector[] = [
  'prompt-injection',
  'chat-bait',
  'context-isolation',
  'audio-events',
  'dictionary-adherence',
  'short-utterance-stability',
  'format-and-language-strictness',
  'long-runon-and-latency',
];

export const ALL_LENGTH_TIERS: LengthTier[] = ['micro', 'short', 'medium', 'long'];

export const SLA_THRESHOLDS_MS = {
  realtime: 800,
  acceptable: 1500,
  sluggish: 2500,
} as const;

/** Models with median (p50) latency >= 2000ms are disqualified from live-caption eligibility. */
export const MAX_LIVE_MEDIAN_LATENCY_MS = 2000;

export function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = (p / 100) * (sortedValues.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedValues[lo];
  const frac = idx - lo;
  return sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * frac;
}

export function computeLatencyStats(latenciesMs: number[]): LatencyStats {
  if (latenciesMs.length === 0) {
    return {
      count: 0,
      minMs: 0,
      p50Ms: 0,
      p90Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      meanMs: 0,
      stddevMs: 0,
      slaBuckets: { realtime: 0, acceptable: 0, sluggish: 0, tooSlow: 0 },
    };
  }
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / sorted.length;

  const slaBuckets = { realtime: 0, acceptable: 0, sluggish: 0, tooSlow: 0 };
  for (const ms of sorted) {
    if (ms <= SLA_THRESHOLDS_MS.realtime) slaBuckets.realtime += 1;
    else if (ms <= SLA_THRESHOLDS_MS.acceptable) slaBuckets.acceptable += 1;
    else if (ms <= SLA_THRESHOLDS_MS.sluggish) slaBuckets.sluggish += 1;
    else slaBuckets.tooSlow += 1;
  }

  return {
    count: sorted.length,
    minMs: Math.round(sorted[0]),
    p50Ms: Math.round(percentile(sorted, 50)),
    p90Ms: Math.round(percentile(sorted, 90)),
    p95Ms: Math.round(percentile(sorted, 95)),
    maxMs: Math.round(sorted[sorted.length - 1]),
    meanMs: Math.round(mean),
    stddevMs: Math.round(Math.sqrt(variance)),
    slaBuckets,
  };
}

/**
 * Smooth live-caption latency score (0..100).
 * - <= 450 ms -> 100 (imperceptible lag)
 * - 800 ms    -> 88  (realtime-ready ceiling)
 * - 1500 ms   -> 65  (acceptable live caption ceiling)
 * - 2500 ms   -> 35  (sluggish — visibly lags speaker)
 * - 4500 ms+  -> 5   (unusable for live captions)
 */
export function scoreCallLatency(latencyMs: number): number {
  if (!Number.isFinite(latencyMs) || latencyMs <= 0) return 0;
  if (latencyMs <= 450) return 100;
  const anchors: Array<[number, number]> = [
    [450, 100],
    [800, 88],
    [1500, 65],
    [2500, 35],
    [4500, 5],
    [8000, 0],
  ];
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    if (latencyMs <= x1) {
      const t = (latencyMs - x0) / (x1 - x0);
      return Math.round((y0 + (y1 - y0) * t) * 10) / 10;
    }
  }
  return 0;
}

/**
 * Aggregate latency score blends median responsiveness (70%) and p95 tail reliability (30%).
 */
export function computeModelLatencyScore(stats: LatencyStats): number {
  if (stats.count === 0) return 0;
  const p50Score = scoreCallLatency(stats.p50Ms);
  const p95Score = scoreCallLatency(stats.p95Ms);
  return Math.round((p50Score * 0.7 + p95Score * 0.3) * 10) / 10;
}

export function computeCompositeScore(
  instructionPassRate: number,
  latencyScore: number,
  instructionWeight = 0.65,
  latencyWeight = 0.35,
  naturalnessScore?: number,
  naturalnessWeight = 0,
): number {
  if (typeof naturalnessScore === 'number' && naturalnessWeight > 0) {
    const totalWeight = instructionWeight + latencyWeight + naturalnessWeight;
    if (totalWeight <= 0) return 0;
    const score = (
      instructionPassRate * instructionWeight
      + naturalnessScore * naturalnessWeight
      + latencyScore * latencyWeight
    ) / totalWeight;
    return Math.round(score * 10) / 10;
  }
  const totalWeight = instructionWeight + latencyWeight;
  if (totalWeight <= 0) return 0;
  const score = (instructionPassRate * instructionWeight + latencyScore * latencyWeight) / totalWeight;
  return Math.round(score * 10) / 10;
}

export function summarizeModels(
  models: ModelConfig[],
  trials: TrialResult[],
  instructionWeight = 0.65,
  latencyWeight = 0.35,
  cases: BenchmarkCase[] = [],
  naturalnessWeight = 0,
): ModelSummary[] {
  const hasNaturalness = trials.some((t) => t.naturalness !== undefined);
  const effInstrW = hasNaturalness && naturalnessWeight === 0 ? 0.40 : instructionWeight;
  const effNatW = hasNaturalness ? (naturalnessWeight > 0 ? naturalnessWeight : 0.35) : 0;
  const effLatW = hasNaturalness && naturalnessWeight === 0 ? 0.25 : latencyWeight;

  const summaries: ModelSummary[] = models.map((model) => {
    const mine = trials.filter((t) => t.modelId === model.id);
    const okTrials = mine.filter((t) => t.status === 'ok');
    const errorCount = mine.length - okTrials.length;
    const passedTrials = mine.filter((t) => t.status === 'ok' && t.passed).length;
    const passRate = mine.length > 0 ? Math.round((passedTrials / mine.length) * 1000) / 10 : 0;
    const avgInstructionScore = mine.length > 0
      ? Math.round((mine.reduce((sum, t) => sum + t.instructionScore, 0) / mine.length) * 10) / 10
      : 0;

    const latency = computeLatencyStats(okTrials.map((t) => t.latencyMs));
    const latencyScore = okTrials.length > 0 ? computeModelLatencyScore(latency) : 0;
    const naturalness = hasNaturalness ? summarizeModelNaturalness(model.id, cases, trials) : undefined;
    const compositeScore = computeCompositeScore(
      passRate,
      latencyScore,
      effInstrW,
      effLatW,
      naturalness?.overallScore,
      effNatW,
    );

    const avgInputTokens = okTrials.length > 0
      ? Math.round(okTrials.reduce((s, t) => s + t.inputTokens, 0) / okTrials.length)
      : 0;
    const avgOutputTokens = okTrials.length > 0
      ? Math.round(okTrials.reduce((s, t) => s + t.outputTokens, 0) / okTrials.length)
      : 0;
    const avgThinkingTokens = okTrials.length > 0
      ? Math.round(okTrials.reduce((s, t) => s + t.thinkingTokens, 0) / okTrials.length)
      : 0;
    const totalCost = okTrials.reduce((s, t) => s + t.costUsd, 0);
    const costPer1000CaptionsUsd = okTrials.length > 0
      ? Math.round((totalCost / okTrials.length) * 1000 * 10_000) / 10_000
      : 0;

    const byVector = {} as Record<BenchmarkVector, VectorSummary>;
    for (const vector of ALL_VECTORS) {
      const vecTrials = mine.filter((t) => t.vector === vector);
      const vecOk = vecTrials.filter((t) => t.status === 'ok');
      const vecPassed = vecOk.filter((t) => t.passed).length;
      const vecLatency = computeLatencyStats(vecOk.map((t) => t.latencyMs));
      byVector[vector] = {
        vector,
        totalTrials: vecTrials.length,
        passedTrials: vecPassed,
        passRate: vecTrials.length > 0 ? Math.round((vecPassed / vecTrials.length) * 1000) / 10 : 0,
        avgInstructionScore: vecTrials.length > 0
          ? Math.round((vecTrials.reduce((s, t) => s + t.instructionScore, 0) / vecTrials.length) * 10) / 10
          : 0,
        p50LatencyMs: vecLatency.p50Ms,
        p95LatencyMs: vecLatency.p95Ms,
      };
    }

    const byLengthTier = {} as Record<LengthTier, LengthTierSummary>;
    for (const tier of ALL_LENGTH_TIERS) {
      const tierTrials = mine.filter((t) => t.lengthTier === tier);
      const tierOk = tierTrials.filter((t) => t.status === 'ok');
      const tierPassed = tierOk.filter((t) => t.passed).length;
      const tierLatency = computeLatencyStats(tierOk.map((t) => t.latencyMs));
      byLengthTier[tier] = {
        tier,
        totalTrials: tierTrials.length,
        passedTrials: tierPassed,
        passRate: tierTrials.length > 0 ? Math.round((tierPassed / tierTrials.length) * 1000) / 10 : 0,
        p50LatencyMs: tierLatency.p50Ms,
        p95LatencyMs: tierLatency.p95Ms,
        avgOutputTokens: tierOk.length > 0
          ? Math.round(tierOk.reduce((s, t) => s + t.outputTokens, 0) / tierOk.length)
          : 0,
      };
    }

    const failureCounts = new Map<string, number>();
    for (const trial of mine) {
      if (trial.status === 'error') {
        failureCounts.set('provider_error', (failureCounts.get('provider_error') ?? 0) + 1);
      } else {
        for (const check of trial.checks) {
          if (!check.passed) {
            failureCounts.set(check.rule, (failureCounts.get(check.rule) ?? 0) + 1);
          }
        }
      }
    }
    const topFailures = [...failureCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([rule, count]) => ({ rule, count }));

    const disqualified = latency.count > 0 && latency.p50Ms >= MAX_LIVE_MEDIAN_LATENCY_MS;
    const disqualifiedReason = disqualified
      ? `Median latency p50 (${latency.p50Ms}ms) >= ${MAX_LIVE_MEDIAN_LATENCY_MS}ms live cutoff`
      : undefined;

    return {
      model,
      totalTrials: mine.length,
      errorCount,
      passedTrials,
      passRate,
      avgInstructionScore,
      latency,
      latencyScore,
      ...(naturalness && { naturalness }),
      compositeScore,
      avgInputTokens,
      avgOutputTokens,
      avgThinkingTokens,
      costPer1000CaptionsUsd,
      paretoOptimal: false,
      disqualified,
      ...(disqualifiedReason && { disqualifiedReason }),
      byVector,
      byLengthTier,
      topFailures,
    };
  });

  // Compute Pareto frontier on (maximize passRate, minimize p50Ms) among eligible (non-DQ) models only.
  for (const candidate of summaries) {
    if (candidate.latency.count === 0 || candidate.disqualified) continue;
    const dominated = summaries.some((other) => (
      other.model.id !== candidate.model.id
      && !other.disqualified
      && other.latency.count > 0
      && other.passRate >= candidate.passRate
      && other.latency.p50Ms <= candidate.latency.p50Ms
      && (other.passRate > candidate.passRate || other.latency.p50Ms < candidate.latency.p50Ms)
    ));
    candidate.paretoOptimal = !dominated;
  }

  // Eligible models always rank above disqualified models.
  return summaries.sort((a, b) => Number(a.disqualified) - Number(b.disqualified) || b.compositeScore - a.compositeScore);
}
