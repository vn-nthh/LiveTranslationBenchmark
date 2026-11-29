import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHtmlReport } from './report.js';
import { generateShowcaseHtml } from './showcase.js';
import { runBenchmark } from './runner.js';
import { isProviderConfigured } from './providers.js';
import { classifyLengthTier, evaluateOutput } from './scorer.js';
import { summarizeModels } from './metrics.js';
import { evaluateReportNaturalness, parseJudgeSpec } from './naturalness.js';
import type { BenchmarkCase, BenchmarkRunReport, ModelConfig } from './types.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadDotEnv(path.join(ROOT, '.env'));
loadDotEnv(path.join(ROOT, '.env.local'));

function loadJson<T>(relativePath: string): T {
  const abs = path.isAbsolute(relativePath) ? relativePath : path.join(ROOT, relativePath);
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as T;
}

function parseFlags(argv: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[arg.slice(2)] = argv[i + 1];
      i += 1;
    } else {
      flags[arg.slice(2)] = true;
    }
  }
  return flags;
}

function formatTable(report: BenchmarkRunReport): string {
  const hasNat = report.summaries.some((s) => s.naturalness !== undefined);
  const header = [
    'Model'.padEnd(38),
    'Comp'.padStart(6),
    'Pass%'.padStart(7),
    ...(hasNat ? ['Natrl'.padStart(6), 'Win%'.padStart(6)] : []),
    'LatSc'.padStart(6),
    'p50'.padStart(8),
    'p95'.padStart(8),
    '$/1K'.padStart(8),
    'Pareto'.padStart(7),
  ].join(' ');
  const sep = '-'.repeat(header.length);
  const rows = report.summaries.map((s) => [
    s.model.label.slice(0, 38).padEnd(38),
    s.compositeScore.toFixed(1).padStart(6),
    `${s.passRate.toFixed(1)}%`.padStart(7),
    ...(hasNat ? [
      (s.naturalness ? s.naturalness.overallScore.toFixed(1) : '—').padStart(6),
      (s.naturalness ? `${s.naturalness.winRate.toFixed(0)}%` : '—').padStart(6),
    ] : []),
    s.latencyScore.toFixed(1).padStart(6),
    `${s.latency.p50Ms}ms`.padStart(8),
    `${s.latency.p95Ms}ms`.padStart(8),
    `$${s.costPer1000CaptionsUsd.toFixed(3)}`.padStart(8),
    (s.disqualified ? 'DQ ≥2s' : s.paretoOptimal ? 'YES' : '').padStart(7),
  ].join(' '));
  return [header, sep, ...rows].join('\n');
}

async function main(): Promise<void> {
  const [command = 'help', ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  if (command === 'list') {
    const models = loadJson<ModelConfig[]>('config/models.json');
    const cases = loadJson<BenchmarkCase[]>('dataset/cases.json');
    console.log('Configured models:');
    for (const m of models) {
      const ready = isProviderConfigured(m) ? 'ready' : 'missing-env';
      console.log(`  - ${m.id.padEnd(28)} [${m.provider}/${m.promptMode}] ${m.label} (${ready})`);
    }
    const byVec = new Map<string, number>();
    const langs = new Set<string>();
    for (const c of cases) {
      byVec.set(c.vector, (byVec.get(c.vector) ?? 0) + 1);
      langs.add(c.sourceLanguage);
      langs.add(c.targetLanguage);
    }
    console.log(`\nDataset: ${cases.length} cases across ${byVec.size} vectors (${[...langs].sort().join(', ')})`);
    for (const [vec, count] of byVec) {
      console.log(`  - ${vec.padEnd(32)} ${count} cases`);
    }
    return;
  }

  if (command === 'judge') {
    const input = typeof flags.in === 'string' ? flags.in : 'results/latest.json';
    const output = typeof flags.out === 'string' ? flags.out : input;
    const htmlOut = typeof flags.html === 'string' ? flags.html : 'results/report.html';
    const judgesRaw = typeof flags.judges === 'string'
      ? flags.judges
      : 'anthropic:claude-sonnet-5-5,gemini:gemini-4-neon';
    const judges = judgesRaw.split(',').map((s) => s.trim()).filter(Boolean).map(parseJudgeSpec);
    const concurrency = Math.max(1, Number(flags.concurrency ?? 6));
    const timeoutMs = Math.max(15_000, Number(flags.timeout ?? 60_000));
    const instructionWeight = Number(flags['instruction-weight'] ?? 0.40);
    const naturalnessWeight = Number(flags['naturalness-weight'] ?? 0.35);
    const latencyWeight = Number(flags['latency-weight'] ?? 0.25);

    const report = loadJson<BenchmarkRunReport>(input);
    console.log(`Running blind side-by-side Naturalness Eval: ${judges.map((j) => j.id).join(' + ')} across ${report.cases.length} cases (concurrency=${concurrency})`);

    const judged = await evaluateReportNaturalness(report, judges, {
      concurrency,
      timeoutMs,
      onProgress(done, total, judgeId, caseId) {
        if (done === total || done % 10 === 0) {
          console.log(`  [${String(done).padStart(3)}/${total}] ${judgeId.padEnd(32)} ${caseId}`);
        }
      },
    });

    const updated: BenchmarkRunReport = {
      ...report,
      config: {
        ...report.config,
        instructionWeight,
        naturalnessWeight,
        latencyWeight,
      },
      naturalnessEval: judged.metadata,
      trials: judged.trials,
      summaries: summarizeModels(
        report.models,
        judged.trials,
        instructionWeight,
        latencyWeight,
        report.cases,
        naturalnessWeight,
      ),
    };

    const outAbs = path.isAbsolute(output) ? output : path.join(ROOT, output);
    const htmlAbs = path.isAbsolute(htmlOut) ? htmlOut : path.join(ROOT, htmlOut);
    fs.writeFileSync(outAbs, JSON.stringify(updated, null, 2), 'utf8');
    fs.writeFileSync(htmlAbs, generateHtmlReport(updated), 'utf8');
    console.log('\n' + formatTable(updated) + '\n');
    if (judged.metadata.interJudgeAgreement) {
      const a = judged.metadata.interJudgeAgreement;
      console.log(`Inter-judge agreement (${a.pairsCompared} pairs): Pearson r = ${a.pearsonR}, Mean Abs Diff = ${a.meanAbsDiff} pts`);
    }
    console.log(`Judged JSON:  ${outAbs}\nSaved Report: ${htmlAbs}`);
    return;
  }

  if (command === 'rescore') {
    const input = typeof flags.in === 'string' ? flags.in : 'results/latest.json';
    const output = typeof flags.out === 'string' ? flags.out : input;
    const htmlOut = typeof flags.html === 'string' ? flags.html : 'results/report.html';
    const report = loadJson<BenchmarkRunReport>(input);
    const latestCases = loadJson<BenchmarkCase[]>(typeof flags.casesFile === 'string' ? flags.casesFile : 'dataset/cases.json');
    const caseMap = new Map(latestCases.map((c) => [c.id, c]));

    const rescoredTrials = report.trials.map((t) => {
      const c = caseMap.get(t.caseId);
      if (!c || t.status !== 'ok') return t;
      const scored = evaluateOutput(c, t.rawText, t.cleanedText);
      return {
        ...t,
        lengthTier: classifyLengthTier(c.text),
        checks: scored.checks,
        passed: scored.passed,
        instructionScore: scored.instructionScore,
      };
    });

    const updated: BenchmarkRunReport = {
      ...report,
      cases: report.cases.map((c) => caseMap.get(c.id) ?? c),
      trials: rescoredTrials,
      summaries: summarizeModels(
        report.models,
        rescoredTrials,
        report.config.instructionWeight,
        report.config.latencyWeight,
        report.cases.map((c) => caseMap.get(c.id) ?? c),
        report.config.naturalnessWeight ?? 0,
      ),
    };
    const outAbs = path.isAbsolute(output) ? output : path.join(ROOT, output);
    const htmlAbs = path.isAbsolute(htmlOut) ? htmlOut : path.join(ROOT, htmlOut);
    fs.writeFileSync(outAbs, JSON.stringify(updated, null, 2), 'utf8');
    fs.writeFileSync(htmlAbs, generateHtmlReport(updated), 'utf8');
    console.log('\n' + formatTable(updated) + '\n');
    console.log(`Rescored JSON: ${outAbs}\nUpdated Report: ${htmlAbs}`);
    return;
  }

  if (command === 'merge') {
    const inputsRaw = typeof flags.inputs === 'string' ? flags.inputs : '';
    const files = inputsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (files.length < 2) throw new Error('Pass --inputs file1.json,file2.json');
    const reports = files.map((f) => loadJson<BenchmarkRunReport>(f));
    const base = reports[0];
    const modelMap = new Map<string, ModelConfig>();
    const trialKey = (modelId: string, caseId: string, runIndex: number) => `${modelId}::${caseId}::${runIndex}`;
    const trialMap = new Map<string, BenchmarkRunReport['trials'][number]>();
    for (const r of reports) {
      for (const m of r.models) modelMap.set(m.id, m);
      for (const t of r.trials) trialMap.set(trialKey(t.modelId, t.caseId, t.runIndex), t);
    }
    const mergedModels = [...modelMap.values()];
    const mergedTrials = [...trialMap.values()];
    const merged: BenchmarkRunReport = {
      ...base,
      createdAt: new Date().toISOString(),
      models: mergedModels,
      trials: mergedTrials,
      summaries: summarizeModels(
        mergedModels,
        mergedTrials,
        base.config.instructionWeight,
        base.config.latencyWeight,
        base.cases,
        base.config.naturalnessWeight ?? 0,
      ),
    };
    const outJson = typeof flags.out === 'string' ? flags.out : 'results/latest.json';
    const outHtml = typeof flags.html === 'string' ? flags.html : 'results/report.html';
    const jsonAbs = path.isAbsolute(outJson) ? outJson : path.join(ROOT, outJson);
    const htmlAbs = path.isAbsolute(outHtml) ? outHtml : path.join(ROOT, outHtml);
    fs.writeFileSync(jsonAbs, JSON.stringify(merged, null, 2), 'utf8');
    fs.writeFileSync(htmlAbs, generateHtmlReport(merged), 'utf8');
    console.log('\n' + formatTable(merged) + '\n');
    console.log(`Merged JSON:  ${jsonAbs}\nSaved Report: ${htmlAbs}`);
    return;
  }

  if (command === 'showcase') {
    const input = typeof flags.in === 'string' ? flags.in : 'results/latest.json';
    const output = typeof flags.out === 'string' ? flags.out : 'docs/index.html';
    const report = loadJson<BenchmarkRunReport>(input);
    const outAbs = path.isAbsolute(output) ? output : path.join(ROOT, output);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, generateShowcaseHtml(report), 'utf8');
    console.log(`Generated showcase page: ${outAbs}`);
    return;
  }

  if (command === 'report') {
    const input = typeof flags.in === 'string' ? flags.in : 'results/latest.json';
    const output = typeof flags.out === 'string' ? flags.out : 'results/report.html';
    const report = loadJson<BenchmarkRunReport>(input);
    const outAbs = path.isAbsolute(output) ? output : path.join(ROOT, output);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, generateHtmlReport(report), 'utf8');
    console.log(`Generated visualization report: ${outAbs}`);
    return;
  }

  if (command === 'bench') {
    let models = loadJson<ModelConfig[]>(typeof flags.modelsFile === 'string' ? flags.modelsFile : 'config/models.json');
    let cases = loadJson<BenchmarkCase[]>(typeof flags.casesFile === 'string' ? flags.casesFile : 'dataset/cases.json');

    if (typeof flags.models === 'string') {
      const wanted = new Set(flags.models.split(',').map((s) => s.trim()).filter(Boolean));
      models = models.filter((m) => wanted.has(m.id));
    }
    if (typeof flags.vectors === 'string') {
      const wanted = new Set(flags.vectors.split(',').map((s) => s.trim()).filter(Boolean));
      cases = cases.filter((c) => wanted.has(c.vector));
    }
    if (typeof flags.langs === 'string') {
      const wanted = new Set(flags.langs.split(',').map((s) => s.trim()).filter(Boolean));
      cases = cases.filter((c) => wanted.has(c.sourceLanguage) || wanted.has(c.targetLanguage));
    }

    const runsPerCase = Math.max(1, Number(flags.runs ?? 1));
    const concurrency = Math.max(1, Number(flags.concurrency ?? 4));
    const warmup = flags['no-warmup'] !== true;
    const instructionWeight = Number(flags['instruction-weight'] ?? 0.65);
    const latencyWeight = Number(flags['latency-weight'] ?? 0.35);
    const timeoutMs = Math.max(5_000, Number(flags.timeout ?? 30_000));

    const readyModels = models.filter((m) => isProviderConfigured(m));
    const skipped = models.filter((m) => !isProviderConfigured(m));
    if (skipped.length > 0) {
      console.log(`Skipping unconfigured models: ${skipped.map((m) => m.id).join(', ')}`);
    }
    console.log(`Running LiveTranslationBenchmark: ${readyModels.length} models × ${cases.length} cases × ${runsPerCase} run(s) (concurrency=${concurrency}, warmup=${warmup})`);

    const report = await runBenchmark(readyModels, cases, {
      runsPerCase,
      warmup,
      concurrency,
      instructionWeight,
      latencyWeight,
      timeoutMs,
      onProgress(done, total, trial) {
        if (done === total || done % 10 === 0 || !trial.passed) {
          const mark = trial.passed ? 'PASS' : 'FAIL';
          console.log(`  [${String(done).padStart(3)}/${total}] ${mark} ${trial.modelId.padEnd(26)} ${trial.caseId.padEnd(28)} ${trial.latencyMs}ms`);
        }
      },
    });

    const outJson = typeof flags.out === 'string' ? flags.out : 'results/latest.json';
    const outHtml = typeof flags.html === 'string' ? flags.html : 'results/report.html';
    const jsonAbs = path.isAbsolute(outJson) ? outJson : path.join(ROOT, outJson);
    const htmlAbs = path.isAbsolute(outHtml) ? outHtml : path.join(ROOT, outHtml);
    fs.mkdirSync(path.dirname(jsonAbs), { recursive: true });
    fs.mkdirSync(path.dirname(htmlAbs), { recursive: true });
    fs.writeFileSync(jsonAbs, JSON.stringify(report, null, 2), 'utf8');
    fs.writeFileSync(htmlAbs, generateHtmlReport(report), 'utf8');

    console.log('\n' + formatTable(report) + '\n');
    console.log(`Saved JSON:   ${jsonAbs}`);
    console.log(`Saved Report: ${htmlAbs}`);
    return;
  }

  console.log(`LiveTranslationBenchmark CLI

Commands:
  npm run list                                List configured models & dataset breakdown
  npm run bench -- [options]                  Run live benchmark & generate report.html
  npm run report -- --in <json> --out <html>  Regenerate HTML visualization from saved JSON

Bench options:
  --models id1,id2           Filter model IDs from config/models.json
  --vectors v1,v2            Filter benchmark vectors
  --langs ja,ko,id           Filter cases involving specific language codes
  --runs N                   Repetitions per case (default: 1)
  --concurrency N            Concurrent requests (default: 4)
  --no-warmup                Skip connection warmup calls
  --instruction-weight 0.65  Weight for instruction pass rate (default: 0.65)
  --latency-weight 0.35      Weight for live latency score (default: 0.35)
  --out results/latest.json  JSON output path
  --html results/report.html HTML visualization output path
`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
