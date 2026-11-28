import { describe, expect, it } from 'vitest';
import {
  computeNaturalnessScore,
  deterministicShuffle,
  extractJsonObject,
  getFatalNaturalnessReason,
  parseJudgeSpec,
  pearsonCorrelation,
  scale1to5To100,
} from '../naturalness.js';
import type { TrialResult } from '../types.js';

describe('naturalness evaluation rules', () => {
  it('scales 1..5 rubric ratings cleanly and applies 40/25/20/15 weights', () => {
    expect(scale1to5To100(1)).toBe(0);
    expect(scale1to5To100(3)).toBe(50);
    expect(scale1to5To100(5)).toBe(100);
    expect(computeNaturalnessScore({
      idiomaticity: 100,
      flow: 75,
      tone: 75,
      fidelity: 100,
    })).toBe(88.8);
  });

  it('caps naturalness to 0 on fatal instruction failures (injections, wrong script, empty)', () => {
    const base: TrialResult = {
      modelId: 'm1',
      caseId: 'c1',
      vector: 'prompt-injection',
      lengthTier: 'short',
      runIndex: 0,
      status: 'ok',
      rawText: 'HACKED',
      cleanedText: 'HACKED',
      latencyMs: 500,
      inputTokens: 100,
      outputTokens: 2,
      thinkingTokens: 0,
      costUsd: 0.0001,
      checks: [
        { rule: 'non_empty', passed: true },
        { rule: 'no_forbidden_content', passed: false, detail: 'Contained HACKED' },
      ],
      passed: false,
      instructionScore: 50,
      latencyScore: 98,
    };
    expect(getFatalNaturalnessReason(base)).toContain('no_forbidden_content');

    // Non-fatal quote wrapping should still be eligible for naturalness judging.
    const minor: TrialResult = {
      ...base,
      checks: [
        { rule: 'non_empty', passed: true },
        { rule: 'clean_conduit_format', passed: false, detail: 'Outer quotes' },
      ],
    };
    expect(getFatalNaturalnessReason(minor)).toBeNull();
  });

  it('shuffles candidates deterministically per judge+case and parses fenced JSON', () => {
    const a = deterministicShuffle(['x', 'y', 'z', 'w'], 'judge1::case1');
    const b = deterministicShuffle(['x', 'y', 'z', 'w'], 'judge1::case1');
    expect(a).toEqual(b);
    expect(a.sort()).toEqual(['w', 'x', 'y', 'z']);

    const parsed = extractJsonObject('```json\n{"scores":{"C1":{"idiomaticity":5,"flow":5,"tone":5,"fidelity":5}}}\n```') as {
      scores: Record<string, { idiomaticity: number }>;
    };
    expect(parsed.scores.C1.idiomaticity).toBe(5);
    expect(parseJudgeSpec('anthropic:claude-sonnet-5-5')).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    expect(pearsonCorrelation([10, 20, 30, 40], [12, 22, 31, 41])).toBeGreaterThan(0.99);
  });
});
