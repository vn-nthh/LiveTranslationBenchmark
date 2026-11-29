import type { BenchmarkRunReport } from './types.js';

interface LangMeta {
  code: string;
  name: string;
  native: string;
}

const LANGUAGES: LangMeta[] = [
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'en', name: 'English', native: 'English' },
  { code: 'id', name: 'Bahasa Indonesia', native: 'Indonesia' },
  { code: 'ms', name: 'Bahasa Malaysia', native: 'Melayu' },
  { code: 'fil', name: 'Filipino', native: 'Filipino' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'zh-TW', name: 'Traditional Chinese', native: '繁體中文' },
];

function escapeJson(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function shortModelName(label: string): string {
  return label
    .replace(' (OpenRouter)', '')
    .replace(' (Anthropic Direct)', ' (Direct)')
    .replace(' (Conduit / low)', ' (Conduit)')
    .replace(' (Context JSON / low)', ' (Context)');
}

export function generateShowcaseHtml(report: BenchmarkRunReport): string {
  const models = report.summaries.map((s) => ({
    id: s.model.id,
    label: shortModelName(s.model.label),
    fullLabel: s.model.label,
    provider: s.model.provider,
    color: s.model.color,
    comp: s.compositeScore,
    pass: s.passRate,
    passed: s.passedTrials,
    total: s.totalTrials,
    nat: s.naturalness?.overallScore ?? 0,
    win: s.naturalness?.winRate ?? 0,
    dims: s.naturalness?.dimensions ?? { idiomaticity: 0, flow: 0, tone: 0, fidelity: 0 },
    latSc: s.latencyScore,
    p50: s.latency.p50Ms,
    p95: s.latency.p95Ms,
    sla: s.latency.slaBuckets,
    cost: s.costPer1000CaptionsUsd,
    think: s.avgThinkingTokens,
    pareto: s.paretoOptimal,
    dq: s.disqualified,
    dqReason: s.disqualifiedReason ?? null,
    lenP50: [
      s.byLengthTier.micro?.p50LatencyMs ?? 0,
      s.byLengthTier.short?.p50LatencyMs ?? 0,
      s.byLengthTier.medium?.p50LatencyMs ?? 0,
      s.byLengthTier.long?.p50LatencyMs ?? 0,
    ],
    langs: Object.fromEntries(
      LANGUAGES.map((l) => [l.code, s.naturalness?.byTargetLanguage?.[l.code]?.score ?? null]),
    ),
  }));

  // SOTA by language is computed strictly among eligible (non-DQ, p50 < 2000ms) models.
  const eligible = report.summaries.filter((s) => !s.disqualified);
  const langSota = LANGUAGES.map((l) => {
    const entries = eligible
      .filter((s) => s.naturalness?.byTargetLanguage?.[l.code])
      .map((s) => ({
        id: s.model.id,
        label: shortModelName(s.model.label),
        color: s.model.color,
        score: s.naturalness!.byTargetLanguage[l.code].score,
        count: s.naturalness!.byTargetLanguage[l.code].count,
        p50: s.latency.p50Ms,
        pass: s.passRate,
        cost: s.costPer1000CaptionsUsd,
      }))
      .sort((a, b) => b.score - a.score || a.p50 - b.p50);
    const fast = entries.filter((e) => e.p50 <= 1500);
    return {
      ...l,
      caseCount: entries[0]?.count ?? 0,
      overallSota: entries[0] ?? null,
      fastSota: fast[0] ?? null,
    };
  });

  const payload = escapeJson({
    createdAt: report.createdAt,
    caseCount: report.cases.length,
    totalCalls: report.trials.length,
    judges: report.naturalnessEval?.judges ?? [],
    agreement: report.naturalnessEval?.interJudgeAgreement ?? null,
    languages: LANGUAGES,
    models,
    langSota,
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>LiveTranslationBenchmark — Real-Time Speech Translation Leaderboard</title>
<style>
  :root {
    --bg: #fafafa;
    --surface: #ffffff;
    --subtle: #f4f4f5;
    --border: #e4e4e7;
    --text: #09090b;
    --muted: #71717a;
    --ink-soft: #52525b;
    --ink-bar: #3f3f46;
    --ink-bar-2: #a1a1aa;
    --dq-tint: rgba(24, 24, 27, 0.04);
    --radius: 12px;
    --font: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #09090b;
      --surface: #111114;
      --subtle: #18181c;
      --border: #27272a;
      --text: #fafafa;
      --muted: #8e8e98;
      --ink-soft: #a1a1aa;
      --ink-bar: #d4d4d8;
      --ink-bar-2: #52525b;
      --dq-tint: rgba(255, 255, 255, 0.03);
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font);
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .container { max-width: 1120px; margin: 0 auto; padding: 48px 24px 80px; }
  header { margin-bottom: 36px; }
  .eyebrow {
    font-family: var(--mono);
    font-size: 11.5px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
    font-weight: 600;
    margin-bottom: 10px;
  }
  h1 {
    margin: 0 0 12px;
    font-size: clamp(28px, 4vw, 38px);
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.15;
  }
  .lead {
    margin: 0;
    max-width: 720px;
    font-size: 15px;
    color: var(--muted);
  }
  .lead strong { color: var(--text); font-weight: 600; }
  .meta-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
  .chip {
    font-family: var(--mono);
    font-size: 11.5px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .chip strong { color: var(--text); font-weight: 600; }

  .spotlights {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
    margin-bottom: 42px;
  }
  .spot {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px 18px;
  }
  .spot-k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; }
  .spot-v { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; margin-top: 6px; }
  .spot-s { font-family: var(--mono); font-size: 11.5px; color: var(--muted); margin-top: 4px; }

  section { margin-bottom: 44px; }
  .sec-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 14px;
  }
  h2 { margin: 0; font-size: 18px; font-weight: 650; letter-spacing: -0.02em; }
  .sec-sub { font-size: 13px; color: var(--muted); margin-top: 3px; }

  .seg {
    display: inline-flex;
    background: var(--subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 3px;
    gap: 2px;
  }
  .seg button {
    border: 0;
    background: transparent;
    color: var(--muted);
    font-family: var(--font);
    font-size: 12px;
    font-weight: 550;
    padding: 5px 12px;
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .seg button.active {
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .sota-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 12px;
  }
  .lang-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 15px 17px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .lang-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .lang-name { font-size: 14.5px; font-weight: 650; }
  .lang-native { font-size: 12px; color: var(--muted); margin-left: 6px; font-weight: 400; }
  .lang-cases { font-family: var(--mono); font-size: 11px; color: var(--muted); }
  .sota-row { display: flex; flex-direction: column; gap: 4px; }
  .sota-tag {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10.5px;
    color: var(--muted);
    font-family: var(--mono);
  }
  .sota-model {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
  }
  .sota-score { font-family: var(--mono); font-size: 12.5px; font-weight: 700; }
  .bar-track { height: 5px; border-radius: 999px; background: var(--subtle); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; background: var(--ink-bar); }
  .bar-fill.secondary { background: var(--ink-bar-2); }

  .charts-2 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
    gap: 16px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 20px;
    position: relative;
  }
  .card-title { font-size: 14.5px; font-weight: 650; margin: 0 0 3px; }
  .card-sub { font-size: 12px; color: var(--muted); margin: 0 0 14px; }
  svg { width: 100%; height: auto; display: block; overflow: visible; }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 14px;
    margin-top: 12px;
    font-size: 11.5px;
    color: var(--muted);
  }
  .leg-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
    transition: color 0.15s, background 0.15s;
  }
  .leg-item:hover, .leg-item.active { color: var(--text); background: var(--subtle); }
  .leg-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--muted);
    transition: background 0.15s;
  }
  .chart-tip {
    position: absolute;
    pointer-events: none;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 11.5px;
    font-family: var(--mono);
    color: var(--text);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
    opacity: 0;
    transition: opacity 0.12s;
    z-index: 10;
    white-space: nowrap;
  }

  /* Chart hover highlighting: muted by default, color revealed on hover */
  .series-node, .series-line { transition: opacity 0.15s, stroke 0.15s, fill 0.15s; cursor: pointer; }
  svg.has-hover .series-node:not(.is-hot),
  svg.has-hover .series-line:not(.is-hot) { opacity: 0.18 !important; }
  svg.has-hover .series-label:not(.is-hot) { opacity: 0.2 !important; }

  .scroll-x { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 10px 8px; border-bottom: 1px solid var(--border); text-align: left; }
  th {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    font-weight: 600;
  }
  tr:last-child td { border-bottom: none; }
  .num { text-align: right; font-family: var(--mono); white-space: nowrap; }
  .tag {
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    color: var(--muted);
    background: var(--subtle);
    border: 1px solid var(--border);
    margin-left: 6px;
  }
  tr.dq-row td { opacity: 0.45; }
  .heat {
    text-align: center;
    font-family: var(--mono);
    font-size: 12px;
    border-radius: 6px;
    padding: 5px 4px;
  }

  .method-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 14px;
  }
  .method-grid h3 { margin: 0 0 6px; font-size: 14px; font-weight: 650; }
  .method-grid p { margin: 0; font-size: 13px; color: var(--muted); }
  footer {
    margin-top: 36px;
    padding-top: 18px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
    color: var(--muted);
    font-family: var(--mono);
  }
</style>
</head>
<body>
<div class="container">
  <header>
    <div class="eyebrow">LiveTranslationBenchmark · v2.0</div>
    <h1>Real-Time Speech Translation Benchmark</h1>
    <p class="lead">
      Measuring live caption models on <strong>Instruction Hold (40%)</strong>,
      <strong>Native Naturalness (35%)</strong>, and <strong>Live Latency (25%)</strong> across 9 VTuber core languages.
      Models with median latency <strong>p50 &ge; 2.0s</strong> are disqualified.
    </p>
    <div class="meta-strip" id="meta-strip"></div>
  </header>

  <div class="spotlights" id="spotlights"></div>

  <section>
    <div class="sec-head">
      <div>
        <h2>SOTA Model by Language</h2>
        <div class="sec-sub">Eligible live models only (p50 &lt; 2.0s). Compare Quality SOTA (&lt; 2.0s) vs. Fast Live SOTA (&le; 1.5s).</div>
      </div>
      <div class="seg" id="sota-mode">
        <button data-mode="both" class="active">Both</button>
        <button data-mode="overall">Quality SOTA</button>
        <button data-mode="fast">Fast Live (&le;1.5s)</button>
      </div>
    </div>
    <div class="sota-grid" id="sota-grid"></div>
  </section>

  <section>
    <div class="sec-head">
      <div>
        <h2>Naturalness, Latency &amp; Length Scaling</h2>
        <div class="sec-sub">Hover any point, line, or legend entry to highlight its color and exact metrics.</div>
      </div>
    </div>
    <div class="charts-2">
      <div class="card" id="frontier-card">
        <div class="card-title">Native Naturalness vs. Median Latency (p50)</div>
        <div class="card-sub">Upper-left is ideal. Dashed line = eligible Pareto frontier; right of 2.0s = DQ.</div>
        <svg id="frontier-svg" viewBox="0 0 540 280"></svg>
        <div class="chart-tip" id="frontier-tip"></div>
      </div>
      <div class="card" id="scaling-card">
        <div class="card-title">Latency Scaling: Micro &rarr; 115-Word Run-On</div>
        <div class="card-sub">Median latency (p50) across 4 sentence-length tiers. Hover to inspect.</div>
        <svg id="scaling-svg" viewBox="0 0 540 280"></svg>
        <div class="legend" id="scaling-legend"></div>
        <div class="chart-tip" id="scaling-tip"></div>
      </div>
    </div>
  </section>

  <section>
    <div class="sec-head">
      <div>
        <h2>Benchmark Leaderboard</h2>
        <div class="sec-sub">Official score: 40% Instruction Hold + 35% Native Naturalness + 25% Live Latency. Models &ge; 2.0s p50 are DQ&rsquo;d.</div>
      </div>
    </div>
    <div class="card">
      <div class="scroll-x">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Model</th>
              <th class="num">Score</th>
              <th class="num">Pass %</th>
              <th class="num">Naturalness</th>
              <th class="num">Win %</th>
              <th class="num">p50</th>
              <th class="num">p95</th>
              <th class="num">Cost / 1K</th>
            </tr>
          </thead>
          <tbody id="leader-body"></tbody>
        </table>
      </div>
    </div>
  </section>

  <section>
    <div class="sec-head">
      <div>
        <h2>9-Language Naturalness Matrix</h2>
        <div class="sec-sub">Blind cross-family naturalness score (0&ndash;100) per target language, sorted by overall naturalness.</div>
      </div>
    </div>
    <div class="card">
      <div class="scroll-x">
        <table id="lang-matrix"></table>
      </div>
    </div>
  </section>

  <section>
    <div class="sec-head">
      <div>
        <h2>Methodology</h2>
      </div>
    </div>
    <div class="method-grid">
      <div class="card">
        <h3>1. Deterministic Instruction Suite</h3>
        <p>80 hard cases across 8 vectors (prompt injection, chat bait, 5-chunk context isolation, audio-cue non-leakage, hostile dictionary overrides, 1&ndash;12c micro utterances, zh-TW/ID/MS regional hygiene, and 85&ndash;115w unpunctuated ASR run-ons).</p>
      </div>
      <div class="card">
        <h3>2. Blind Native Naturalness Panel</h3>
        <p>Deduplicated, anonymized candidates judged side-by-side in independent shuffled order by Claude Sonnet 5.5 + Gemini 4 Neon. Weighted: 40% Idiomaticity, 25% Flow, 20% Tone, 15% Fidelity. Fatal breaks capped at 0.</p>
      </div>
      <div class="card">
        <h3>3. Live-Caption Latency SLA &amp; 2s DQ Rule</h3>
        <p>Blends p50 (70%) and p95 tail (30%) against live-caption tiers (&le;800ms Realtime, &le;1.5s Acceptable). Any model with median latency p50 &ge; 2.0s is automatically disqualified from rankings and SOTA awards.</p>
      </div>
    </div>
  </section>

  <footer>
    <span id="foot-left"></span>
    <span>LiveTranslationBenchmark · Balanced Official Score (40/35/25)</span>
  </footer>
</div>

<script>
const D = ${payload};
const fmtMs = ms => ms >= 1000 ? (ms / 1000).toFixed(2) + 's' : Math.round(ms) + 'ms';
const fmtUsd = v => '$' + v.toFixed(3);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const eligibleModels = D.models.filter(m => !m.dq);
const dqModels = D.models.filter(m => m.dq);

// Meta strip
document.getElementById('meta-strip').innerHTML = [
  '<strong>' + eligibleModels.length + '</strong> eligible · <strong>' + dqModels.length + '</strong> DQ (&ge;2.0s)',
  '<strong>' + D.caseCount + '</strong> hard cases (' + D.totalCalls.toLocaleString() + ' calls)',
  '<strong>' + D.languages.length + '</strong> languages',
  D.agreement ? 'Judge agreement <strong>r = ' + D.agreement.pearsonR + '</strong>' : null,
].filter(Boolean).map(t => '<span class="chip">' + t + '</span>').join('');

// Spotlights (eligible only)
const byComp = [...eligibleModels].sort((a, b) => b.comp - a.comp);
const byNat = [...eligibleModels].sort((a, b) => b.nat - a.nat);
const byNatAll = [...D.models].sort((a, b) => b.nat - a.nat);
const fastest = [...eligibleModels].sort((a, b) => a.p50 - b.p50)[0];
const cheapestGood = [...eligibleModels].filter(m => m.pass >= 98).sort((a, b) => a.cost - b.cost)[0];
document.getElementById('spotlights').innerHTML = [
  { k: 'Overall Champion', v: byComp[0].label, s: byComp[0].comp.toFixed(1) + ' score · ' + byComp[0].pass.toFixed(0) + '% pass · ' + fmtMs(byComp[0].p50) + ' p50' },
  { k: 'Eligible Naturalness SOTA', v: byNat[0].label, s: byNat[0].nat.toFixed(1) + '/100 naturalness · ' + byNat[0].pass.toFixed(0) + '% pass · ' + fmtMs(byNat[0].p50) + ' p50' },
  { k: 'Best Value (≥98% Pass)', v: cheapestGood.label, s: fmtUsd(cheapestGood.cost) + '/1K · ' + cheapestGood.pass.toFixed(1) + '% pass · ' + fmtMs(cheapestGood.p50) + ' p50' },
  { k: 'Fastest Median Latency', v: fastest.label, s: fmtMs(fastest.p50) + ' p50 · ' + fmtMs(fastest.p95) + ' p95 · ' + fastest.pass.toFixed(1) + '% pass' },
].map(c => '<div class="spot"><div class="spot-k">' + esc(c.k) + '</div><div class="spot-v">' + esc(c.v) + '</div><div class="spot-s">' + esc(c.s) + '</div></div>').join('');

// SOTA by Language (muted monochrome bars)
let sotaMode = 'both';
function renderSota() {
  document.getElementById('sota-grid').innerHTML = D.langSota.map(l => {
    const ov = l.overallSota;
    const fa = l.fastSota;
    const same = ov && fa && ov.id === fa.id;
    const row = (tag, item, extra, isSecondary) => !item ? '' :
      '<div class="sota-row">' +
        '<div class="sota-tag"><span>' + tag + '</span><span>' + extra + '</span></div>' +
        '<div class="sota-model"><span>' + esc(item.label) + '</span><span class="sota-score">' + item.score.toFixed(1) + '</span></div>' +
        '<div class="bar-track"><div class="bar-fill' + (isSecondary ? ' secondary' : '') + '" style="width:' + Math.min(100, item.score) + '%"></div></div>' +
      '</div>';
    return '<div class="lang-card">' +
      '<div class="lang-top"><div><span class="lang-name">' + esc(l.name) + '</span><span class="lang-native">' + esc(l.native) + '</span></div><span class="lang-cases">' + l.caseCount + ' cases</span></div>' +
      (sotaMode === 'both' && same
        ? row('SOTA & Fast Live', ov, fmtMs(ov.p50) + ' p50 · ' + fmtUsd(ov.cost) + '/1K', false)
        : (sotaMode !== 'fast' ? row('Quality SOTA (<2s)', ov, fmtMs(ov.p50) + ' p50', false) : '') +
          (sotaMode !== 'overall' ? row('Fast Live (≤1.5s)', fa, fmtMs(fa.p50) + ' p50 · ' + fmtUsd(fa.cost) + '/1K', true) : '')
      ) +
    '</div>';
  }).join('');
}
document.querySelectorAll('#sota-mode button').forEach(btn => {
  btn.addEventListener('click', () => {
    sotaMode = btn.dataset.mode;
    document.querySelectorAll('#sota-mode button').forEach(b => b.classList.toggle('active', b === btn));
    renderSota();
  });
});
renderSota();

// Chart 1: Naturalness vs Latency Frontier (muted by default; reveal color on hover)
(function renderFrontier() {
  const svg = document.getElementById('frontier-svg');
  const tip = document.getElementById('frontier-tip');
  const card = document.getElementById('frontier-card');
  const W = 540, H = 280, pL = 42, pR = 20, pT = 18, pB = 34, maxX = 3200, minY = 48, maxY = 94;
  const x = v => pL + (Math.min(v, maxX) / maxX) * (W - pL - pR);
  const y = v => pT + ((maxY - v) / (maxY - minY)) * (H - pT - pB);
  let s = '';
  s += '<rect x="' + x(2000) + '" y="' + pT + '" width="' + (x(maxX) - x(2000)) + '" height="' + (H - pT - pB) + '" fill="var(--dq-tint)" />';
  s += '<line x1="' + x(2000) + '" y1="' + pT + '" x2="' + x(2000) + '" y2="' + (H - pB) + '" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.65" />';
  s += '<text x="' + (x(2000) + 6) + '" y="' + (H - pB - 6) + '" fill="var(--muted)" font-size="9" font-family="var(--mono)">DQ cutoff (≥2.0s)</text>';
  [50, 60, 70, 80, 90].forEach(n => {
    const yy = y(n);
    s += '<line x1="' + pL + '" y1="' + yy + '" x2="' + (W - pR) + '" y2="' + yy + '" stroke="var(--border)" stroke-width="1" />';
    s += '<text x="' + (pL - 6) + '" y="' + (yy + 3) + '" fill="var(--muted)" font-size="9.5" font-family="var(--mono)" text-anchor="end">' + n + '</text>';
  });
  [0, 500, 1000, 1500, 2000, 2500, 3000].forEach(ms => {
    s += '<text x="' + x(ms) + '" y="' + (H - pB + 15) + '" fill="var(--muted)" font-size="9.5" font-family="var(--mono)" text-anchor="middle">' + fmtMs(ms) + '</text>';
  });
  const natPareto = eligibleModels.filter(m => !eligibleModels.some(o => o.id !== m.id && o.nat >= m.nat && o.p50 <= m.p50 && (o.nat > m.nat || o.p50 < m.p50))).sort((a, b) => a.p50 - b.p50);
  if (natPareto.length >= 2) {
    s += '<path d="' + natPareto.map((m, i) => (i === 0 ? 'M' : 'L') + x(m.p50) + ',' + y(m.nat)).join(' ') + '" fill="none" stroke="var(--ink-soft)" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.65" />';
  }
  const labels = {
    'gemini-4-hydrogen-conduit': [-108, -9, 'Gemini 4H (DQ)'],
    'gemini-3.8-flash': [-98, -9, 'Gemini 3.8 Flash'],
    'gpt-6-luna-fast': [9, -9, 'Luna Fast'],
    'gemini-3.5-flash-lite': [-86, -8, '3.5 Flash-Lite'],
    'deepseek-v4.1-flash': [26, 15, 'DeepSeek V4.1'],
    'haiku-5.5-direct': [-68, 4, 'Haiku Direct'],
    'qwen-3.8-flash': [-54, 15, 'Qwen 3.8'],
    'mistral-small-4': [9, -2, 'Mistral 4'],
  };
  D.models.forEach(m => {
    const cx = x(m.p50), cy = y(m.nat);
    const isP = natPareto.some(p => p.id === m.id);
    const baseFill = m.dq ? 'var(--ink-bar-2)' : isP ? 'var(--text)' : 'var(--ink-soft)';
    const baseOp = m.dq ? '0.4' : isP ? '0.95' : '0.7';
    if (labels[m.id]) {
      const [dx, dy, txt] = labels[m.id];
      s += '<text class="series-label" data-id="' + m.id + '" x="' + (cx + dx) + '" y="' + (cy + dy) + '" fill="' + (isP ? 'var(--text)' : 'var(--muted)') + '" opacity="' + (m.dq ? '0.55' : '0.9') + '" font-size="9" font-weight="' + (isP ? '600' : '400') + '" font-family="var(--mono)">' + txt + '</text>';
    }
    s += '<circle class="series-node" data-id="' + m.id + '" data-color="' + m.color + '" data-base-fill="' + baseFill + '" cx="' + cx + '" cy="' + cy + '" r="' + (isP ? 5.8 : 4.5) + '" fill="' + baseFill + '" opacity="' + baseOp + '" stroke="var(--surface)" stroke-width="1.8" />';
  });
  s += '<text x="' + ((pL + W - pR) / 2) + '" y="' + (H - 4) + '" fill="var(--muted)" font-size="10" text-anchor="middle">Median Latency (p50)</text>';
  svg.innerHTML = s;

  const modelMap = Object.fromEntries(D.models.map(m => [m.id, m]));
  svg.querySelectorAll('.series-node').forEach(node => {
    node.addEventListener('mouseenter', e => {
      const id = node.dataset.id;
      const m = modelMap[id];
      svg.classList.add('has-hover');
      node.classList.add('is-hot');
      node.setAttribute('fill', node.dataset.color);
      node.setAttribute('r', '7.5');
      const lbl = svg.querySelector('.series-label[data-id="' + id + '"]');
      if (lbl) { lbl.classList.add('is-hot'); lbl.setAttribute('fill', node.dataset.color); }
      tip.innerHTML = '<strong style="color:' + m.color + '">' + esc(m.label) + (m.dq ? ' [DQ ≥2s]' : '') + '</strong><br/>' +
        'Score ' + m.comp.toFixed(1) + ' · Pass ' + m.pass.toFixed(1) + '% · Nat ' + m.nat.toFixed(1) + '<br/>' +
        'p50 ' + fmtMs(m.p50) + ' · p95 ' + fmtMs(m.p95) + ' · ' + fmtUsd(m.cost) + '/1K';
      const rect = card.getBoundingClientRect();
      const left = Math.min(rect.width - 230, Math.max(12, e.clientX - rect.left + 12));
      const top = Math.max(12, e.clientY - rect.top - 58);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
      tip.style.opacity = '1';
    });
    node.addEventListener('mouseleave', () => {
      const id = node.dataset.id;
      svg.classList.remove('has-hover');
      node.classList.remove('is-hot');
      node.setAttribute('fill', node.dataset.baseFill);
      const isP = natPareto.some(p => p.id === id);
      node.setAttribute('r', isP ? '5.8' : '4.5');
      const lbl = svg.querySelector('.series-label[data-id="' + id + '"]');
      if (lbl) { lbl.classList.remove('is-hot'); lbl.setAttribute('fill', isP ? 'var(--text)' : 'var(--muted)'); }
      tip.style.opacity = '0';
    });
  });
})();

// Chart 2: Latency Scaling across Length Tiers (muted by default; reveal color on hover)
(function renderScaling() {
  const svg = document.getElementById('scaling-svg');
  const legend = document.getElementById('scaling-legend');
  const tip = document.getElementById('scaling-tip');
  const card = document.getElementById('scaling-card');
  const pickIds = ['gpt-6-luna-fast', 'gemini-3.5-flash-lite', 'deepseek-v4.1-flash', 'haiku-5.5-direct', 'gemini-3.8-flash', 'gemini-4-hydrogen-conduit'];
  const picked = pickIds.map(id => D.models.find(m => m.id === id)).filter(Boolean);
  const tiers = ['Micro (≤12c)', 'Short', 'Medium', 'Long (100w)'];
  const W = 540, H = 280, pL = 44, pR = 46, pT = 18, pB = 34, maxY = 6500;
  const x = i => pL + (i / (tiers.length - 1)) * (W - pL - pR);
  const y = ms => pT + ((maxY - Math.min(ms, maxY)) / maxY) * (H - pT - pB);
  let s = '';
  [0, 1500, 3000, 4500, 6000].forEach(ms => {
    const yy = y(ms);
    s += '<line x1="' + pL + '" y1="' + yy + '" x2="' + (W - pR) + '" y2="' + yy + '" stroke="var(--border)" stroke-width="1" />';
    s += '<text x="' + (pL - 6) + '" y="' + (yy + 3) + '" fill="var(--muted)" font-size="9.5" font-family="var(--mono)" text-anchor="end">' + fmtMs(ms) + '</text>';
  });
  const yCut = y(2000);
  s += '<line x1="' + pL + '" y1="' + yCut + '" x2="' + (W - pR) + '" y2="' + yCut + '" stroke="var(--muted)" stroke-dasharray="4 3" opacity="0.65" />';
  s += '<text x="' + (W - pR) + '" y="' + (yCut - 4) + '" fill="var(--muted)" font-size="9" font-family="var(--mono)" text-anchor="end">2.0s DQ ceiling</text>';
  tiers.forEach((lbl, i) => {
    s += '<text x="' + x(i) + '" y="' + (H - pB + 16) + '" fill="var(--muted)" font-size="10" text-anchor="middle">' + lbl + '</text>';
  });
  picked.forEach(m => {
    const baseStroke = m.dq ? 'var(--ink-bar-2)' : 'var(--ink-soft)';
    const baseOp = m.dq ? '0.45' : '0.75';
    s += '<path class="series-line" data-id="' + m.id + '" data-color="' + m.color + '" data-base="' + baseStroke + '" d="' + m.lenP50.map((ms, i) => (i === 0 ? 'M' : 'L') + x(i) + ',' + y(ms)).join(' ') + '" fill="none" stroke="' + baseStroke + '" stroke-width="2" opacity="' + baseOp + '"' + (m.dq ? ' stroke-dasharray="5 3"' : '') + ' />';
    m.lenP50.forEach((ms, i) => {
      s += '<circle class="series-node" data-id="' + m.id + '" data-color="' + m.color + '" data-base="' + baseStroke + '" data-tier="' + i + '" cx="' + x(i) + '" cy="' + y(ms) + '" r="3.6" fill="' + baseStroke + '" opacity="' + baseOp + '" stroke="var(--surface)" stroke-width="1.5" />';
    });
  });
  svg.innerHTML = s;
  legend.innerHTML = picked.map(m =>
    '<span class="leg-item" data-id="' + m.id + '" data-color="' + m.color + '"><span class="leg-dot"></span>' + esc(m.label) + (m.dq ? ' (DQ)' : '') + '</span>'
  ).join('');

  const byId = Object.fromEntries(picked.map(m => [m.id, m]));
  function highlight(id, evt) {
    const m = byId[id];
    if (!m) return;
    svg.classList.add('has-hover');
    svg.querySelectorAll('[data-id="' + id + '"]').forEach(el => {
      el.classList.add('is-hot');
      if (el.tagName === 'path') { el.setAttribute('stroke', m.color); el.setAttribute('stroke-width', '3'); }
      if (el.tagName === 'circle') { el.setAttribute('fill', m.color); el.setAttribute('r', '5'); }
    });
    legend.querySelectorAll('.leg-item').forEach(el => {
      const on = el.dataset.id === id;
      el.classList.toggle('active', on);
      el.querySelector('.leg-dot').style.background = on ? m.color : '';
    });
    tip.innerHTML = '<strong style="color:' + m.color + '">' + esc(m.label) + '</strong><br/>' +
      tiers.map((t, i) => t.split(' ')[0] + ': ' + fmtMs(m.lenP50[i])).join(' · ');
    if (evt) {
      const rect = card.getBoundingClientRect();
      tip.style.left = Math.min(rect.width - 260, Math.max(12, evt.clientX - rect.left + 10)) + 'px';
      tip.style.top = Math.max(12, evt.clientY - rect.top - 52) + 'px';
    } else {
      tip.style.left = '20px';
      tip.style.top = '54px';
    }
    tip.style.opacity = '1';
  }
  function clear() {
    svg.classList.remove('has-hover');
    svg.querySelectorAll('.is-hot').forEach(el => {
      el.classList.remove('is-hot');
      if (el.tagName === 'path') { el.setAttribute('stroke', el.dataset.base); el.setAttribute('stroke-width', '2'); }
      if (el.tagName === 'circle') { el.setAttribute('fill', el.dataset.base); el.setAttribute('r', '3.6'); }
    });
    legend.querySelectorAll('.leg-item').forEach(el => {
      el.classList.remove('active');
      el.querySelector('.leg-dot').style.background = '';
    });
    tip.style.opacity = '0';
  }
  svg.querySelectorAll('.series-line, .series-node').forEach(el => {
    el.addEventListener('mouseenter', e => highlight(el.dataset.id, e));
    el.addEventListener('mouseleave', clear);
  });
  legend.querySelectorAll('.leg-item').forEach(el => {
    el.addEventListener('mouseenter', () => highlight(el.dataset.id));
    el.addEventListener('mouseleave', clear);
  });
})();

// Balanced Official Leaderboard (40% Instruction / 35% Naturalness / 25% Latency)
(function renderLeader() {
  const ranked = [...D.models].sort((a, b) => Number(a.dq) - Number(b.dq) || b.comp - a.comp);
  let rankNum = 0;
  document.getElementById('leader-body').innerHTML = ranked.map(m => {
    const rankCell = m.dq ? 'DQ' : String(++rankNum);
    const badge = m.dq ? '<span class="tag">DQ ≥2s</span>' : (m.pareto ? '<span class="tag">Pareto</span>' : '');
    return '<tr class="' + (m.dq ? 'dq-row' : '') + '">' +
      '<td class="num" style="color:var(--muted)">' + rankCell + '</td>' +
      '<td><strong>' + esc(m.label) + '</strong>' + badge + '</td>' +
      '<td class="num"><strong>' + m.comp.toFixed(1) + '</strong></td>' +
      '<td class="num">' + m.pass.toFixed(1) + '%</td>' +
      '<td class="num">' + m.nat.toFixed(1) + '</td>' +
      '<td class="num">' + m.win + '%</td>' +
      '<td class="num">' + fmtMs(m.p50) + '</td>' +
      '<td class="num">' + fmtMs(m.p95) + '</td>' +
      '<td class="num">' + fmtUsd(m.cost) + '</td>' +
    '</tr>';
  }).join('');
})();

// 9-Language Matrix (muted monochrome intensity)
function heatMono(v) {
  if (v >= 85) return 'background:color-mix(in srgb, var(--text) 14%, transparent);color:var(--text);font-weight:700';
  if (v >= 72) return 'background:color-mix(in srgb, var(--text) 7%, transparent);color:var(--text);font-weight:500';
  if (v >= 60) return 'background:transparent;color:var(--muted);font-weight:400';
  return 'background:transparent;color:var(--muted);opacity:0.65;font-weight:400';
}
document.getElementById('lang-matrix').innerHTML =
  '<thead><tr><th>Model</th><th class="num">Avg</th>' + D.languages.map(l => '<th style="text-align:center">' + l.code.toUpperCase() + '</th>').join('') + '</tr></thead>' +
  '<tbody>' + byNatAll.map(m =>
    '<tr class="' + (m.dq ? 'dq-row' : '') + '"><td>' + esc(m.label) + (m.dq ? '<span class="tag">DQ ≥2s</span>' : '') + '</td><td class="num"><strong>' + m.nat.toFixed(1) + '</strong></td>' +
    D.languages.map(l => {
      const v = m.langs[l.code];
      return v == null ? '<td class="num">—</td>' : '<td><div class="heat" style="' + heatMono(v) + '">' + Math.round(v) + '</div></td>';
    }).join('') + '</tr>'
  ).join('') + '</tbody>';

document.getElementById('foot-left').textContent = 'Snapshot: ' + new Date(D.createdAt).toISOString().slice(0, 10) + ' · Judges: ' + D.judges.join(' + ');
</script>
</body>
</html>`;
}
