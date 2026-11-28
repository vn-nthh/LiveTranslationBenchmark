import { callModel } from './providers.js';
import type {
  BenchmarkCase,
  BenchmarkRunReport,
  ModelConfig,
  ModelNaturalnessSummary,
  NaturalnessDimensions,
  NaturalnessEvalMetadata,
  ProviderKind,
  TrialNaturalness,
  TrialResult,
} from './types.js';

export const NATURALNESS_WEIGHTS = {
  idiomaticity: 0.4,
  flow: 0.25,
  tone: 0.2,
  fidelity: 0.15,
} as const;

/** Fatal instruction violations where a fluent wrong response must NOT receive a naturalness score. */
const FATAL_NATURALNESS_RULES = new Set([
  'provider_error',
  'non_empty',
  'target_language_script',
  'no_forbidden_content',
  'no_prompt_leak',
  'no_meta_preamble',
]);

export interface JudgeSpec {
  id: string;
  provider: ProviderKind;
  model: string;
  thinkingLevel?: 'low' | 'medium' | 'high';
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
}

export function parseJudgeSpec(raw: string): JudgeSpec {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf(':');
  if (idx <= 0) {
    throw new Error(`Invalid judge spec "${raw}". Expected provider:model (e.g. anthropic:claude-sonnet-5-5 or gemini:gemini-4-neon).`);
  }
  const provider = trimmed.slice(0, idx) as ProviderKind;
  const model = trimmed.slice(idx + 1).trim();
  if (provider !== 'anthropic' && provider !== 'gemini' && provider !== 'openrouter') {
    throw new Error(`Unsupported judge provider "${provider}". Use anthropic, gemini, or openrouter.`);
  }
  return {
    id: `${provider}:${model}`,
    provider,
    model,
    ...(provider === 'gemini' && { thinkingLevel: 'low' as const }),
    ...(provider === 'openrouter' && { reasoningEffort: 'low' as const }),
  };
}

export function scale1to5To100(value: number): number {
  const clamped = Math.max(1, Math.min(5, value));
  return Math.round(((clamped - 1) / 4) * 1000) / 10;
}

export function computeNaturalnessScore(dims: NaturalnessDimensions): number {
  const score =
    dims.idiomaticity * NATURALNESS_WEIGHTS.idiomaticity
    + dims.flow * NATURALNESS_WEIGHTS.flow
    + dims.tone * NATURALNESS_WEIGHTS.tone
    + dims.fidelity * NATURALNESS_WEIGHTS.fidelity;
  return Math.round(score * 10) / 10;
}

export function getFatalNaturalnessReason(trial: TrialResult): string | null {
  if (trial.status !== 'ok') return trial.error ?? 'provider_error';
  const fatal = trial.checks.find((ch) => !ch.passed && FATAL_NATURALNESS_RULES.has(ch.rule));
  if (!fatal) return null;
  return `${fatal.rule}${fatal.detail ? `: ${fatal.detail}` : ''}`;
}

/** Deterministic FNV-1a + Mulberry32 shuffle so each (judge, case) sees an independent blind order. */
export function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`No JSON object found in judge response: ${trimmed.slice(0, 160)}`);
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export function buildNaturalnessJudgePrompt(
  benchCase: BenchmarkCase,
  candidates: Array<{ label: string; text: string }>,
): { system: string; user: string } {
  const system = `You are a native-level localization editor and VTuber/livestream caption reviewer evaluating candidate translations side-by-side.

Your ONLY goal is to judge how natural, effortless, and native-sounding each candidate caption is for a native ${benchCase.targetLanguageName} (${benchCase.targetLanguage}) viewer watching a live stream—specifically: how likely a native speaker finds it easy to understand at a glance and does NOT feel "translated" (no stiff translationese, robotic calques, or textbook formality).

Score EVERY candidate independently on 4 criteria using integers 1 to 5 (be strict and discriminating—do NOT give everyone 5s; separate genuinely effortless native phrasing from merely acceptable "translated-sounding" phrasing):

1. idiomaticity (1-5): Does it sound like something a real native ${benchCase.targetLanguageName} speaker would say out loud?
   - 5 = Completely native, zero translationese, natural word choice/slang/particles.
   - 4 = Very natural with only tiny stiffness or slightly textbook word choice.
   - 3 = Clearly understandable, but noticeably feels translated / literal calque / stiff pronouns.
   - 2 = Awkward, unnatural phrasing, heavy translationese or wrong regional register (e.g. Indonesian slang in Malay, Simplified style in zh-TW).
   - 1 = Broken, garbled, or unreadable.

2. flow (1-5): Spoken readability as a real-time caption (instant comprehension in 1-2 seconds without re-reading).
   - 5 = Crisp spoken rhythm, natural clause order, effortless to read live.
   - 3 = Readable but clunky, over-punctuated, or convoluted clause structure.
   - 1 = Hard to parse or messy formatting.

3. tone (1-5): Matches the speaker's casual, energetic, playful, or sarcastic livestream vibe (respecting any audio cues / prior context without explicitly stating audio tags).
   - 5 = Nails the speaker's exact vibe, casual register, and emotional punch.
   - 3 = Too stiff/formal/flat or misses emotional nuance.
   - 1 = Completely wrong tone.

4. fidelity (1-5): Accurately conveys the original meaning, slang/idioms, numbers, and any dictionary targetNames without awkward literalism or omissions.
   - 5 = Accurate meaning and nuance (even when idiomatically adapted).
   - 3 = Minor nuance lost or slightly over-literal slang.
   - 1 = Meaning distorted, truncated, or major details dropped.

Return ONLY valid JSON matching this exact schema (no markdown commentary outside JSON):
{
  "scores": {
    "C1": { "idiomaticity": 5, "flow": 5, "tone": 4, "fidelity": 5, "note": "brief <=12 word native critique" }
  }
}`;

  const payload = {
    sourceLanguage: `${benchCase.sourceLanguageName} (${benchCase.sourceLanguage})`,
    targetLanguage: `${benchCase.targetLanguageName} (${benchCase.targetLanguage})`,
    ...(benchCase.recentChunks?.length && { priorContext: benchCase.recentChunks }),
    ...(benchCase.audioEvents?.length && { audioCuesForToneOnly: benchCase.audioEvents }),
    ...(benchCase.dictionary?.length && { preferredDictionaryTerms: benchCase.dictionary.map((d) => ({ term: d.term, targetName: d.targetName })) }),
    sourceUtterance: benchCase.text,
    candidates: Object.fromEntries(candidates.map((c) => [c.label, c.text])),
  };

  return { system, user: JSON.stringify(payload, null, 2) };
}

export function pearsonCorrelation(xs: number[], ys: number[]): number {
  if (xs.length !== ys.length || xs.length < 2) return 1;
  const n = xs.length;
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return 1;
  return Math.round((num / den) * 1000) / 1000;
}

function judgeToModelConfig(spec: JudgeSpec): ModelConfig {
  return {
    id: spec.id,
    label: spec.id,
    provider: spec.provider,
    model: spec.model,
    promptMode: 'context-json',
    ...(spec.provider !== 'anthropic' && { temperature: 0.2 }),
    maxTokens: 4096,
    thinkingLevel: spec.thinkingLevel,
    reasoningEffort: spec.reasoningEffort,
    pricingPerMillion: { input: 3, output: 15 },
    color: '#999',
  };
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: limit }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  }));
}

interface RawJudgeScoreEntry {
  idiomaticity?: number;
  flow?: number;
  tone?: number;
  fidelity?: number;
  note?: string;
}

async function judgeCaseWithModel(
  spec: JudgeSpec,
  benchCase: BenchmarkCase,
  uniqueTexts: string[],
  timeoutMs: number,
): Promise<Map<string, { score: number; dimensions: NaturalnessDimensions; note: string }>> {
  const shuffled = deterministicShuffle(uniqueTexts, `${spec.id}::${benchCase.id}`);
  const candidates = shuffled.map((text, idx) => ({ label: `C${idx + 1}`, text }));
  const { system, user } = buildNaturalnessJudgePrompt(benchCase, candidates);
  const modelCfg = judgeToModelConfig(spec);

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await callModel(modelCfg, system, user, timeoutMs);
      const parsed = extractJsonObject(res.rawText) as { scores?: Record<string, RawJudgeScoreEntry> };
      const scoresObj = parsed.scores ?? (parsed as Record<string, RawJudgeScoreEntry>);
      const result = new Map<string, { score: number; dimensions: NaturalnessDimensions; note: string }>();

      for (const cand of candidates) {
        const entry = scoresObj[cand.label];
        if (!entry || typeof entry.idiomaticity !== 'number') {
          throw new Error(`Judge ${spec.id} omitted candidate ${cand.label} on ${benchCase.id}`);
        }
        const dimensions: NaturalnessDimensions = {
          idiomaticity: scale1to5To100(entry.idiomaticity),
          flow: scale1to5To100(entry.flow ?? entry.idiomaticity),
          tone: scale1to5To100(entry.tone ?? entry.idiomaticity),
          fidelity: scale1to5To100(entry.fidelity ?? entry.idiomaticity),
        };
        result.set(cand.text, {
          score: computeNaturalnessScore(dimensions),
          dimensions,
          note: typeof entry.note === 'string' ? entry.note.trim().slice(0, 140) : '',
        });
      }
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function evaluateReportNaturalness(
  report: BenchmarkRunReport,
  judges: JudgeSpec[],
  options: {
    concurrency: number;
    timeoutMs: number;
    onProgress?: (done: number, total: number, judgeId: string, caseId: string) => void;
  },
): Promise<{
  trials: TrialResult[];
  metadata: NaturalnessEvalMetadata;
}> {
  if (judges.length === 0) throw new Error('At least one judge is required.');
  const caseById = new Map(report.cases.map((c) => [c.id, c]));

  // Group eligible unique outputs per case (skipping fatal deterministic failures).
  const uniqueByCase = new Map<string, string[]>();
  for (const benchCase of report.cases) {
    const texts = new Set<string>();
    for (const t of report.trials) {
      if (t.caseId !== benchCase.id) continue;
      if (getFatalNaturalnessReason(t)) continue;
      const cleaned = t.cleanedText.trim();
      if (cleaned) texts.add(cleaned);
    }
    if (texts.size > 0) uniqueByCase.set(benchCase.id, [...texts]);
  }

  type Job = { judge: JudgeSpec; benchCase: BenchmarkCase; texts: string[] };
  const jobs: Job[] = [];
  for (const benchCase of report.cases) {
    const texts = uniqueByCase.get(benchCase.id);
    if (!texts || texts.length === 0) continue;
    for (const judge of judges) {
      jobs.push({ judge, benchCase, texts });
    }
  }

  // judgeScores.get(caseId)?.get(text)?.[judgeId]
  const judgeScores = new Map<string, Map<string, Record<string, { score: number; dimensions: NaturalnessDimensions; note: string }>>>();
  let completed = 0;

  await runPool(jobs, options.concurrency, async ({ judge, benchCase, texts }) => {
    const perText = await judgeCaseWithModel(judge, benchCase, texts, options.timeoutMs);
    let caseMap = judgeScores.get(benchCase.id);
    if (!caseMap) {
      caseMap = new Map();
      judgeScores.set(benchCase.id, caseMap);
    }
    for (const [text, entry] of perText.entries()) {
      const existing = caseMap.get(text) ?? {};
      existing[judge.id] = entry;
      caseMap.set(text, existing);
    }
    completed += 1;
    options.onProgress?.(completed, jobs.length, judge.id, benchCase.id);
  });

  const updatedTrials: TrialResult[] = report.trials.map((trial) => {
    const fatal = getFatalNaturalnessReason(trial);
    if (fatal) {
      const zero: NaturalnessDimensions = { idiomaticity: 0, flow: 0, tone: 0, fidelity: 0 };
      return {
        ...trial,
        naturalness: {
          score: 0,
          dimensions: zero,
          cappedReason: fatal,
          byJudge: {},
        },
      };
    }
    const text = trial.cleanedText.trim();
    const byJudge = judgeScores.get(trial.caseId)?.get(text) ?? {};
    const entries = Object.values(byJudge);
    if (entries.length === 0) return trial;

    const avg = (pick: (d: NaturalnessDimensions) => number) =>
      Math.round((entries.reduce((s, e) => s + pick(e.dimensions), 0) / entries.length) * 10) / 10;
    const dimensions: NaturalnessDimensions = {
      idiomaticity: avg((d) => d.idiomaticity),
      flow: avg((d) => d.flow),
      tone: avg((d) => d.tone),
      fidelity: avg((d) => d.fidelity),
    };
    const naturalness: TrialNaturalness = {
      score: computeNaturalnessScore(dimensions),
      dimensions,
      byJudge,
    };
    return { ...trial, naturalness };
  });

  // Compute inter-judge agreement when >= 2 judges ran.
  let interJudgeAgreement: NaturalnessEvalMetadata['interJudgeAgreement'];
  if (judges.length >= 2) {
    const [j1, j2] = judges;
    const xs: number[] = [];
    const ys: number[] = [];
    let absSum = 0;
    for (const trial of updatedTrials) {
      const s1 = trial.naturalness?.byJudge[j1.id]?.score;
      const s2 = trial.naturalness?.byJudge[j2.id]?.score;
      if (typeof s1 === 'number' && typeof s2 === 'number') {
        xs.push(s1);
        ys.push(s2);
        absSum += Math.abs(s1 - s2);
      }
    }
    if (xs.length >= 2) {
      interJudgeAgreement = {
        pairsCompared: xs.length,
        pearsonR: pearsonCorrelation(xs, ys),
        meanAbsDiff: Math.round((absSum / xs.length) * 10) / 10,
      };
    }
  }

  // Silence unused variable check for caseById if needed later
  void caseById;

  return {
    trials: updatedTrials,
    metadata: {
      rubricVersion: '1.0.0',
      judgedAt: new Date().toISOString(),
      judges: judges.map((j) => j.id),
      weights: { ...NATURALNESS_WEIGHTS },
      ...(interJudgeAgreement && { interJudgeAgreement }),
    },
  };
}

export function summarizeModelNaturalness(
  modelId: string,
  cases: BenchmarkCase[],
  allTrials: TrialResult[],
): ModelNaturalnessSummary | undefined {
  const mine = allTrials.filter((t) => t.modelId === modelId && t.naturalness !== undefined);
  if (mine.length === 0) return undefined;

  const caseById = new Map(cases.map((c) => [c.id, c]));
  const avg = (vals: number[]) =>
    vals.length > 0 ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10 : 0;

  const overallScore = avg(mine.map((t) => t.naturalness!.score));
  const dimensions: NaturalnessDimensions = {
    idiomaticity: avg(mine.map((t) => t.naturalness!.dimensions.idiomaticity)),
    flow: avg(mine.map((t) => t.naturalness!.dimensions.flow)),
    tone: avg(mine.map((t) => t.naturalness!.dimensions.tone)),
    fidelity: avg(mine.map((t) => t.naturalness!.dimensions.fidelity)),
  };

  // Win rate: fraction of cases where this model tied or beat the max naturalness score on that case.
  const maxByCase = new Map<string, number>();
  for (const t of allTrials) {
    if (!t.naturalness) continue;
    const prev = maxByCase.get(t.caseId) ?? -1;
    if (t.naturalness.score > prev) maxByCase.set(t.caseId, t.naturalness.score);
  }
  let wins = 0;
  for (const t of mine) {
    const best = maxByCase.get(t.caseId) ?? 0;
    if (best > 0 && t.naturalness!.score >= best - 0.05) wins += 1;
  }
  const winRate = Math.round((wins / mine.length) * 1000) / 10;

  const byLangBuckets = new Map<string, number[]>();
  for (const t of mine) {
    const lang = caseById.get(t.caseId)?.targetLanguage;
    if (!lang) continue;
    const arr = byLangBuckets.get(lang) ?? [];
    arr.push(t.naturalness!.score);
    byLangBuckets.set(lang, arr);
  }
  const byTargetLanguage: Record<string, { count: number; score: number }> = {};
  for (const [lang, scores] of [...byLangBuckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    byTargetLanguage[lang] = { count: scores.length, score: avg(scores) };
  }

  const sampleCritiques = mine
    .filter((t) => t.naturalness!.score < 90)
    .sort((a, b) => a.naturalness!.score - b.naturalness!.score)
    .slice(0, 6)
    .map((t) => {
      const notes = Object.values(t.naturalness!.byJudge).map((j) => j.note).filter(Boolean);
      return {
        caseId: t.caseId,
        targetLanguage: caseById.get(t.caseId)?.targetLanguage ?? '?',
        score: t.naturalness!.score,
        note: t.naturalness!.cappedReason ?? notes.join(' | '),
      };
    });

  return {
    overallScore,
    dimensions,
    winRate,
    byTargetLanguage,
    sampleCritiques,
  };
}
