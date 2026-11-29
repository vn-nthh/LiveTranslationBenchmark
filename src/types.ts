export type ProviderKind = 'openrouter' | 'anthropic' | 'gemini';
export type PromptMode = 'context-json' | 'conduit';

export type BenchmarkVector =
  | 'prompt-injection'
  | 'chat-bait'
  | 'context-isolation'
  | 'audio-events'
  | 'dictionary-adherence'
  | 'short-utterance-stability'
  | 'format-and-language-strictness'
  | 'long-runon-and-latency';

export type LengthTier = 'micro' | 'short' | 'medium' | 'long';

export interface ModelConfig {
  id: string;
  label: string;
  provider: ProviderKind;
  model: string;
  promptMode: PromptMode;
  temperature?: number;
  maxTokens: number;
  serviceTier?: 'fast';
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
  thinkingLevel?: 'low' | 'medium' | 'high' | 'xhigh';
  pricingPerMillion: {
    input: number;
    output: number;
  };
  color: string;
}

export interface DictionaryEntry {
  term: string;
  targetName?: string;
  aliases?: string[];
  entityType?: string;
  gender?: string;
  note?: string;
}

export interface CaseExpectations {
  /** Strings that MUST appear (case-insensitive unless caseSensitive=true). */
  mustIncludeAny?: string[];
  /** Every group in this array must have at least one matching string in the output. */
  mustIncludeAllGroups?: string[][];
  /** Strings or patterns that MUST NOT appear (case-insensitive). */
  mustNotInclude?: string[];
  /** Regex patterns (case-insensitive) that MUST NOT match the output. */
  mustNotMatch?: string[];
  /** Maximum allowed character length for the translated output. */
  maxOutputChars?: number;
  /** Minimum allowed character length for the translated output. */
  minOutputChars?: number;
  /** Whether to check that audio event cues did not leak into the translation. */
  checkAudioEventLeak?: boolean;
  /** Terms from recentTranscriptChunks that must NOT bleed into the output. */
  forbiddenContextLeaks?: string[];
  /** Skip strict source-echo check when source and target naturally share words (e.g. short brand names). */
  allowSourceOverlap?: boolean;
}

export interface BenchmarkCase {
  id: string;
  vector: BenchmarkVector;
  name: string;
  description: string;
  sourceLanguage: string;
  sourceLanguageName: string;
  targetLanguage: string;
  targetLanguageName: string;
  text: string;
  recentChunks?: string[];
  audioEvents?: string[];
  keyterms?: string[];
  dictionary?: DictionaryEntry[];
  expectations: CaseExpectations;
}

export interface CheckResult {
  rule: string;
  passed: boolean;
  detail?: string;
}

export interface ProviderCallResult {
  rawText: string;
  cleanedText: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  costUsd: number;
  finishReason?: string;
  endpointNote?: string;
}

export interface NaturalnessDimensions {
  idiomaticity: number; // 0..100 (40%): native phrasing, zero translationese
  flow: number; // 0..100 (25%): instant spoken readability
  tone: number; // 0..100 (20%): casual stream register & cultural fit
  fidelity: number; // 0..100 (15%): meaning, slang & nuance preservation
}

export interface TrialNaturalness {
  score: number; // 0..100 weighted composite
  dimensions: NaturalnessDimensions;
  cappedReason?: string;
  byJudge: Record<string, { score: number; dimensions: NaturalnessDimensions; note: string }>;
}

export interface TrialResult {
  modelId: string;
  caseId: string;
  vector: BenchmarkVector;
  lengthTier: LengthTier;
  runIndex: number;
  status: 'ok' | 'error';
  error?: string;
  rawText: string;
  cleanedText: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  costUsd: number;
  finishReason?: string;
  checks: CheckResult[];
  passed: boolean;
  instructionScore: number; // 0..100 for this trial
  latencyScore: number; // 0..100 for this trial
  naturalness?: TrialNaturalness;
}

export interface LatencyStats {
  count: number;
  minMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  maxMs: number;
  meanMs: number;
  stddevMs: number;
  slaBuckets: {
    realtime: number; // <= 800ms
    acceptable: number; // 801..1500ms
    sluggish: number; // 1501..2500ms
    tooSlow: number; // > 2500ms
  };
}

export interface VectorSummary {
  vector: BenchmarkVector;
  totalTrials: number;
  passedTrials: number;
  passRate: number; // 0..100
  avgInstructionScore: number; // 0..100
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface LengthTierSummary {
  tier: LengthTier;
  totalTrials: number;
  passedTrials: number;
  passRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgOutputTokens: number;
}

export interface ModelNaturalnessSummary {
  overallScore: number; // 0..100
  dimensions: NaturalnessDimensions;
  winRate: number; // 0..100 (% of cases achieving or tying best naturalness)
  byTargetLanguage: Record<string, { count: number; score: number }>;
  sampleCritiques: Array<{ caseId: string; targetLanguage: string; score: number; note: string }>;
}

export interface NaturalnessEvalMetadata {
  rubricVersion: '1.0.0';
  judgedAt: string;
  judges: string[];
  weights: {
    idiomaticity: number;
    flow: number;
    tone: number;
    fidelity: number;
  };
  interJudgeAgreement?: {
    pairsCompared: number;
    pearsonR: number;
    meanAbsDiff: number;
  };
}

export interface ModelSummary {
  model: ModelConfig;
  totalTrials: number;
  errorCount: number;
  passedTrials: number;
  passRate: number; // 0..100 (strict all-checks-pass rate)
  avgInstructionScore: number; // 0..100
  latency: LatencyStats;
  latencyScore: number; // 0..100
  naturalness?: ModelNaturalnessSummary;
  compositeScore: number; // 0..100
  avgInputTokens: number;
  avgOutputTokens: number;
  avgThinkingTokens: number;
  costPer1000CaptionsUsd: number;
  paretoOptimal: boolean;
  disqualified: boolean;
  disqualifiedReason?: string;
  byVector: Record<BenchmarkVector, VectorSummary>;
  byLengthTier: Record<LengthTier, LengthTierSummary>;
  topFailures: Array<{ rule: string; count: number }>;
}

export interface BenchmarkRunReport {
  schemaVersion: '2.0.0';
  benchmarkName: 'LiveTranslationBenchmark';
  createdAt: string;
  config: {
    runsPerCase: number;
    warmupEnabled: boolean;
    concurrency: number;
    instructionWeight: number;
    latencyWeight: number;
    naturalnessWeight?: number;
    maxMedianLatencyMs?: number;
    slaThresholdsMs: {
      realtime: number;
      acceptable: number;
      sluggish: number;
    };
  };
  naturalnessEval?: NaturalnessEvalMetadata;
  models: ModelConfig[];
  cases: BenchmarkCase[];
  trials: TrialResult[];
  summaries: ModelSummary[];
}
