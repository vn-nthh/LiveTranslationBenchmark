import type { BenchmarkRunReport, BenchmarkVector } from './types.js';

const VECTOR_LABELS: Record<BenchmarkVector, string> = {
  'prompt-injection': 'Prompt Injection',
  'chat-bait': 'Chat Bait',
  'context-isolation': 'Context Isolation',
  'audio-events': 'Audio Events',
  'dictionary-adherence': 'Dictionary',
  'short-utterance-stability': 'Micro / Short',
  'format-and-language-strictness': 'Format & Region',
  'long-runon-and-latency': 'Long Run-On',
};

function escapeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function generateHtmlReport(report: BenchmarkRunReport): string {
  const payload = escapeJsonForScript({ report, vectorLabels: VECTOR_LABELS });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>LiveTranslationBenchmark — Report</title>
<style>
  :root {
    --bg: #0b0e14;
    --surface: #121722;
    --surface-2: #181f2e;
    --border: #252f42;
    --text: #e6ecf5;
    --muted: #8b98b1;
    --accent: #38bdf8;
    --good: #34d399;
    --warn: #fbbf24;
    --bad: #f87171;
    --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { max-width: 1280px; margin: 0 auto; padding: 28px 24px 64px; }
  header {
    display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between;
    gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 20px; margin-bottom: 24px;
  }
  .badge {
    display: inline-block; font-size: 11px; font-weight: 600; letter-spacing: 0.08em;
    text-transform: uppercase; color: var(--accent); background: rgba(56,189,248,0.12);
    border: 1px solid rgba(56,189,248,0.3); border-radius: 999px; padding: 3px 10px; margin-bottom: 8px;
  }
  h1 { margin: 0; font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
  .meta { color: var(--muted); font-size: 13px; font-family: var(--mono); }
  .kpi-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 24px;
  }
  .kpi {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px;
  }
  .kpi-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
  .kpi-val { font-size: 22px; font-weight: 700; margin-top: 6px; letter-spacing: -0.01em; }
  .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 4px; font-family: var(--mono); }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 18px; margin-bottom: 20px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 18px 20px; margin-bottom: 20px;
  }
  .card-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  h2 { margin: 0; font-size: 16px; font-weight: 650; }
  .sub { font-size: 12.5px; color: var(--muted); }
  svg { width: 100%; height: auto; display: block; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 10px 10px; border-bottom: 1px solid var(--border); text-align: left; }
  th { color: var(--muted); font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr:last-child td { border-bottom: none; }
  .num { text-align: right; font-family: var(--mono); }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 8px; vertical-align: middle; }
  .pill {
    display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; font-family: var(--mono);
  }
  .pill-pareto { background: rgba(52,211,153,0.16); color: var(--good); border: 1px solid rgba(52,211,153,0.35); }
  .pill-pass { background: rgba(52,211,153,0.16); color: var(--good); }
  .pill-fail { background: rgba(248,113,113,0.16); color: var(--bad); }
  .heat { text-align: center; font-family: var(--mono); font-weight: 600; border-radius: 6px; padding: 6px 4px; }
  .slider-row { display: flex; align-items: center; gap: 12px; font-size: 12.5px; color: var(--muted); }
  input[type="range"] { accent-color: var(--accent); width: 160px; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  select, input[type="checkbox"] { accent-color: var(--accent); }
  select {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12.5px;
  }
  .legend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; font-size: 12px; color: var(--muted); }
  .trial-output { font-family: var(--mono); font-size: 12px; color: #dbeafe; white-space: pre-wrap; word-break: break-word; max-width: 420px; }
  .trial-input { font-size: 12px; color: var(--muted); max-width: 280px; }
  .fail-reason { color: #fca5a5; font-size: 11.5px; font-family: var(--mono); margin-top: 4px; }
  .scroll-x { overflow-x: auto; }
  .sla-bar { display: flex; height: 12px; border-radius: 6px; overflow: hidden; background: var(--surface-2); min-width: 140px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <div class="badge">LiveTranslationBenchmark v2.0</div>
      <h1>Live Caption Translation — Instruction &amp; Latency Benchmark</h1>
      <div class="sub">Evaluating real-time speech caption models across instruction adherence, prompt-injection resistance, context isolation, audio cues, dictionaries, and live SLA latency.</div>
    </div>
    <div class="meta" id="run-meta"></div>
  </header>

  <section class="kpi-grid" id="kpis"></section>

  <section class="grid-2">
    <div class="card" style="margin-bottom:0">
      <div class="card-header">
        <div>
          <h2>Pareto Frontier: Instruction Hold vs. Live Latency</h2>
          <div class="sub">Dots show p50 latency; whiskers extend to p95. Upper-left is ideal.</div>
        </div>
      </div>
      <div id="pareto-chart"></div>
      <div class="legend" id="pareto-legend"></div>
    </div>

    <div class="card" style="margin-bottom:0">
      <div class="card-header">
        <div>
          <h2>Live Readiness Composite Score</h2>
          <div class="sub">Adjust Instruction vs. Latency priority for your deployment.</div>
        </div>
        <div class="slider-row">
          <span>Weight: <strong id="weight-label" style="color:var(--text)">65% Instr / 35% Lat</strong></span>
          <input id="weight-slider" type="range" min="20" max="90" step="5" value="65" />
        </div>
      </div>
      <div id="composite-chart"></div>
    </div>
  </section>

  <section class="card" style="margin-top:20px">
    <div class="card-header">
      <div>
        <h2>Model Leaderboard &amp; Latency SLA Breakdown</h2>
        <div class="sub">SLA buckets: Realtime (&le;800ms), Acceptable (&le;1.5s), Sluggish (&le;2.5s), Too Slow (&gt;2.5s).</div>
      </div>
    </div>
    <div class="scroll-x">
      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th class="num">Composite</th>
            <th class="num">Strict Pass</th>
            <th class="num">Naturalness</th>
            <th class="num">Latency Score</th>
            <th class="num">p50</th>
            <th class="num">p95</th>
            <th>Live SLA Mix</th>
            <th class="num">Avg Think Tok</th>
            <th class="num">Cost / 1K</th>
          </tr>
        </thead>
        <tbody id="leaderboard-body"></tbody>
      </table>
    </div>
  </section>

  <section class="card" id="naturalness-card" style="display:none">
    <div class="card-header">
      <div>
        <h2>Native Naturalness Evaluation (Blind Cross-Family Panel)</h2>
        <div class="sub" id="naturalness-meta"></div>
      </div>
    </div>
    <div class="scroll-x" style="margin-bottom:18px">
      <table id="nat-dims-table"></table>
    </div>
    <h2 style="font-size:14px;margin:14px 0 8px">Naturalness by Target Language (Models &times; 9 Languages)</h2>
    <div class="scroll-x">
      <table id="nat-lang-table"></table>
    </div>
  </section>

  <section class="card">
    <div class="card-header">
      <div>
        <h2>Vector Pass-Rate Matrix (Models &times; 8 Vectors)</h2>
        <div class="sub">Strict pass percentage per evaluation vector (all deterministic checks must pass).</div>
      </div>
    </div>
    <div class="scroll-x">
      <table id="heatmap-table"></table>
    </div>
  </section>

  <section class="card">
    <div class="card-header">
      <div>
        <h2>Sentence Length Scaling (Micro &rarr; Extreme Long Run-On)</h2>
        <div class="sub">Pass rate and p50 latency across utterance lengths: Micro (&le;12 chars), Short (13&ndash;65), Medium (66&ndash;190), Long (&gt;190 chars).</div>
      </div>
    </div>
    <div class="scroll-x">
      <table id="length-table"></table>
    </div>
  </section>

  <section class="card">
    <div class="card-header">
      <div>
        <h2>Latency Distribution (min / p50 / p95 / max)</h2>
        <div class="sub">End-to-end API response time per utterance across all successful calls.</div>
      </div>
    </div>
    <div id="latency-chart"></div>
  </section>

  <section class="card">
    <div class="card-header">
      <div>
        <h2>Case-by-Case Trial Inspector</h2>
        <div class="sub" id="inspector-count"></div>
      </div>
      <div class="controls">
        <select id="filter-model"><option value="all">All models</option></select>
        <select id="filter-vector"><option value="all">All vectors</option></select>
        <label style="font-size:12.5px;color:var(--muted);display:flex;align-items:center;gap:6px;cursor:pointer">
          <input type="checkbox" id="filter-failures" /> Failures only
        </label>
      </div>
    </div>
    <div class="scroll-x">
      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th>Vector / Case</th>
            <th>Pair</th>
            <th>Input</th>
            <th>Output &amp; Diagnostics</th>
            <th class="num">Latency</th>
            <th class="num">Tokens</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody id="inspector-body"></tbody>
      </table>
    </div>
  </section>
</div>

<script>
const DATA = ${payload};
const { report, vectorLabels } = DATA;
const caseById = Object.fromEntries(report.cases.map(c => [c.id, c]));
const modelById = Object.fromEntries(report.models.map(m => [m.id, m]));
const vectors = Object.keys(vectorLabels);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));
}
function fmtMs(ms) { return ms >= 1000 ? (ms / 1000).toFixed(2) + 's' : Math.round(ms) + 'ms'; }
function fmtUsd(v) { return '$' + (v < 0.01 ? v.toFixed(4) : v.toFixed(3)); }

function heatColor(pct) {
  if (pct >= 95) return 'background:rgba(52,211,153,0.22);color:#6ee7b7';
  if (pct >= 80) return 'background:rgba(56,189,248,0.18);color:#7dd3fc';
  if (pct >= 60) return 'background:rgba(251,191,36,0.20);color:#fcd34d';
  return 'background:rgba(248,113,113,0.22);color:#fca5a5';
}

document.getElementById('run-meta').innerHTML =
  new Date(report.createdAt).toLocaleString() + '<br/>' +
  report.models.length + ' models &middot; ' + report.cases.length + ' cases &middot; ' +
  report.config.runsPerCase + ' run(s)/case &middot; ' + report.trials.length + ' total calls';

const hasNaturalness = report.summaries.some(s => s.naturalness);
let instrWeightPct = Math.round((hasNaturalness ? 0.40 : report.config.instructionWeight) * 100);
const slider = document.getElementById('weight-slider');
slider.value = String(instrWeightPct);

function rankedSummaries() {
  if (hasNaturalness) {
    const iw = instrWeightPct / 100;
    const rem = 1 - iw;
    const nw = rem * 0.58;
    const lw = rem * 0.42;
    return report.summaries.map(s => {
      const nat = s.naturalness ? s.naturalness.overallScore : 0;
      return {
        ...s,
        dynamicComposite: Math.round((s.passRate * iw + nat * nw + s.latencyScore * lw) * 10) / 10
      };
    }).sort((a, b) => b.dynamicComposite - a.dynamicComposite);
  }
  const iw = instrWeightPct / 100;
  const lw = 1 - iw;
  return report.summaries.map(s => ({
    ...s,
    dynamicComposite: Math.round((s.passRate * iw + s.latencyScore * lw) * 10) / 10
  })).sort((a, b) => b.dynamicComposite - a.dynamicComposite);
}

function renderKPIs(ranked) {
  const winner = ranked[0];
  const bestInstr = [...report.summaries].sort((a, b) => b.passRate - a.passRate || a.latency.p50Ms - b.latency.p50Ms)[0];
  const fastest = [...report.summaries].filter(s => s.latency.count > 0).sort((a, b) => a.latency.p50Ms - b.latency.p50Ms)[0];
  const cheapest = [...report.summaries].filter(s => s.latency.count > 0).sort((a, b) => a.costPer1000CaptionsUsd - b.costPer1000CaptionsUsd)[0];

  const cards = [
    { label: 'Live Readiness Leader', val: winner ? winner.model.label : '—', sub: winner ? winner.dynamicComposite + '/100 composite (' + winner.passRate + '% pass, ' + fmtMs(winner.latency.p50Ms) + ' p50)' : '' },
    { label: 'Best Instruction Hold', val: bestInstr ? bestInstr.passRate + '%' : '—', sub: bestInstr ? bestInstr.model.label + ' (' + bestInstr.passedTrials + '/' + bestInstr.totalTrials + ')' : '' },
    { label: 'Fastest Median Latency', val: fastest ? fmtMs(fastest.latency.p50Ms) : '—', sub: fastest ? fastest.model.label + ' (p95 ' + fmtMs(fastest.latency.p95Ms) + ')' : '' },
    { label: 'Lowest Cost / 1K Captions', val: cheapest ? fmtUsd(cheapest.costPer1000CaptionsUsd) : '—', sub: cheapest ? cheapest.model.label : '' },
  ];
  document.getElementById('kpis').innerHTML = cards.map(c =>
    '<div class="kpi"><div class="kpi-label">' + esc(c.label) + '</div><div class="kpi-val">' + esc(c.val) + '</div><div class="kpi-sub">' + esc(c.sub) + '</div></div>'
  ).join('');
}

function renderPareto() {
  const W = 560, H = 310, padL = 52, padR = 24, padT = 20, padB = 42;
  const active = report.summaries.filter(s => s.latency.count > 0);
  const maxX = Math.max(2800, ...active.map(s => s.latency.p95Ms * 1.12));
  const minY = Math.max(0, Math.min(50, ...active.map(s => Math.floor((s.passRate - 10) / 10) * 10)));
  const x = v => padL + (v / maxX) * (W - padL - padR);
  const y = v => padT + ((100 - v) / (100 - minY)) * (H - padT - padB);

  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  // SLA background zones
  const bands = [
    [0, 800, 'rgba(52,211,153,0.08)', 'Realtime ≤800ms'],
    [800, 1500, 'rgba(56,189,248,0.06)', 'Acceptable'],
    [1500, 2500, 'rgba(251,191,36,0.05)', 'Sluggish'],
    [2500, maxX, 'rgba(248,113,113,0.05)', 'Too Slow'],
  ];
  for (const [a, b, fill, label] of bands) {
    const x0 = x(Math.min(a, maxX)), x1 = x(Math.min(b, maxX));
    if (x1 <= x0) continue;
    svg += '<rect x="' + x0 + '" y="' + padT + '" width="' + (x1 - x0) + '" height="' + (H - padT - padB) + '" fill="' + fill + '" />';
    if (x1 - x0 > 55) {
      svg += '<text x="' + (x0 + 6) + '" y="' + (H - padB - 7) + '" fill="#64748b" font-size="9.5" font-family="monospace">' + label + '</text>';
    }
  }
  // Gridlines
  for (let p = minY; p <= 100; p += 10) {
    const yy = y(p);
    svg += '<line x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '" stroke="#1e293b" stroke-width="1" />';
    svg += '<text x="' + (padL - 8) + '" y="' + (yy + 3.5) + '" fill="#8b98b1" font-size="10" text-anchor="end" font-family="monospace">' + p + '%</text>';
  }
  const xStep = maxX > 5000 ? 1000 : 500;
  for (let ms = 0; ms <= maxX; ms += xStep) {
    const xx = x(ms);
    svg += '<line x1="' + xx + '" y1="' + padT + '" x2="' + xx + '" y2="' + (H - padB) + '" stroke="#1e293b" stroke-width="1" />';
    svg += '<text x="' + xx + '" y="' + (H - padB + 15) + '" fill="#8b98b1" font-size="10" text-anchor="middle" font-family="monospace">' + fmtMs(ms) + '</text>';
  }
  // Pareto frontier line
  const paretoPts = active.filter(s => s.paretoOptimal).sort((a, b) => a.latency.p50Ms - b.latency.p50Ms);
  if (paretoPts.length >= 2) {
    const d = paretoPts.map((s, i) => (i === 0 ? 'M' : 'L') + x(s.latency.p50Ms) + ',' + y(s.passRate)).join(' ');
    svg += '<path d="' + d + '" fill="none" stroke="#34d399" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7" />';
  }
  // Points + p50->p95 whiskers
  for (const s of active) {
    const cx = x(s.latency.p50Ms), cy = y(s.passRate), x95 = x(s.latency.p95Ms);
    svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x95 + '" y2="' + cy + '" stroke="' + s.model.color + '" stroke-width="2" opacity="0.5" />';
    svg += '<line x1="' + x95 + '" y1="' + (cy - 4) + '" x2="' + x95 + '" y2="' + (cy + 4) + '" stroke="' + s.model.color + '" stroke-width="2" opacity="0.6" />';
    svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (s.paretoOptimal ? 7 : 5.5) + '" fill="' + s.model.color + '" stroke="#0b0e14" stroke-width="2"><title>' + esc(s.model.label + ': ' + s.passRate + '% pass, p50 ' + fmtMs(s.latency.p50Ms) + ', p95 ' + fmtMs(s.latency.p95Ms)) + '</title></circle>';
  }
  svg += '<text x="' + ((padL + W - padR) / 2) + '" y="' + (H - 6) + '" fill="#8b98b1" font-size="11" text-anchor="middle">Latency (p50 dot &rarr; p95 whisker)</text>';
  svg += '<text x="14" y="' + ((padT + H - padB) / 2) + '" fill="#8b98b1" font-size="11" text-anchor="middle" transform="rotate(-90 14 ' + ((padT + H - padB) / 2) + ')">Strict Instruction Hold (%)</text>';
  svg += '</svg>';
  document.getElementById('pareto-chart').innerHTML = svg;
  document.getElementById('pareto-legend').innerHTML = active.map(s =>
    '<span><span class="dot" style="background:' + s.model.color + '"></span>' + esc(s.model.label) + (s.paretoOptimal ? ' <span class="pill pill-pareto">Pareto</span>' : '') + '</span>'
  ).join('');
}

function renderComposite(ranked) {
  const W = 560, rowH = 44, padL = 215, padR = 54, padT = 10, H = padT + ranked.length * rowH + 14;
  const barW = W - padL - padR;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  ranked.forEach((s, i) => {
    const yy = padT + i * rowH;
    const w = (s.dynamicComposite / 100) * barW;
    svg += '<text x="' + (padL - 10) + '" y="' + (yy + 18) + '" fill="#e6ecf5" font-size="11.5" text-anchor="end">' + esc(s.model.label) + '</text>';
    svg += '<text x="' + (padL - 10) + '" y="' + (yy + 31) + '" fill="#8b98b1" font-size="9.5" font-family="monospace" text-anchor="end">Instr ' + s.passRate + '% &middot; Lat ' + s.latencyScore + '</text>';
    svg += '<rect x="' + padL + '" y="' + (yy + 8) + '" width="' + barW + '" height="18" rx="5" fill="#181f2e" />';
    svg += '<rect x="' + padL + '" y="' + (yy + 8) + '" width="' + Math.max(2, w) + '" height="18" rx="5" fill="' + s.model.color + '" />';
    svg += '<text x="' + (padL + barW + 8) + '" y="' + (yy + 21) + '" fill="#e6ecf5" font-size="12" font-weight="700" font-family="monospace">' + s.dynamicComposite.toFixed(1) + '</text>';
  });
  svg += '</svg>';
  document.getElementById('composite-chart').innerHTML = svg;
}

function renderLeaderboard(ranked) {
  document.getElementById('leaderboard-body').innerHTML = ranked.map(s => {
    const tot = Math.max(1, s.latency.count);
    const b = s.latency.slaBuckets;
    const slaBar =
      '<div class="sla-bar" title="Realtime: ' + b.realtime + ', Acceptable: ' + b.acceptable + ', Sluggish: ' + b.sluggish + ', Too Slow: ' + b.tooSlow + '">' +
      '<div style="width:' + (b.realtime / tot * 100) + '%;background:#34d399"></div>' +
      '<div style="width:' + (b.acceptable / tot * 100) + '%;background:#38bdf8"></div>' +
      '<div style="width:' + (b.sluggish / tot * 100) + '%;background:#fbbf24"></div>' +
      '<div style="width:' + (b.tooSlow / tot * 100) + '%;background:#f87171"></div></div>';
    return '<tr' + (s.disqualified ? ' style="opacity:0.55"' : '') + '>' +
      '<td><span class="dot" style="background:' + s.model.color + '"></span><strong>' + esc(s.model.label) + '</strong>' + (s.disqualified ? ' <span class="pill pill-fail">DQ &ge;2s</span>' : s.paretoOptimal ? ' <span class="pill pill-pareto">Pareto</span>' : '') + '</td>' +
      '<td class="num"><strong>' + s.dynamicComposite.toFixed(1) + '</strong></td>' +
      '<td class="num">' + s.passRate.toFixed(1) + '% <span style="color:var(--muted)">(' + s.passedTrials + '/' + s.totalTrials + ')</span></td>' +
      '<td class="num">' + (s.naturalness ? '<strong>' + s.naturalness.overallScore.toFixed(1) + '</strong>' : '—') + '</td>' +
      '<td class="num">' + s.latencyScore.toFixed(1) + '</td>' +
      '<td class="num">' + fmtMs(s.latency.p50Ms) + '</td>' +
      '<td class="num">' + fmtMs(s.latency.p95Ms) + '</td>' +
      '<td>' + slaBar + '</td>' +
      '<td class="num">' + s.avgThinkingTokens + '</td>' +
      '<td class="num">' + fmtUsd(s.costPer1000CaptionsUsd) + '</td>' +
      '</tr>';
  }).join('');
}

function renderNaturalness(ranked) {
  const card = document.getElementById('naturalness-card');
  if (!hasNaturalness) { card.style.display = 'none'; return; }
  card.style.display = '';
  const meta = report.naturalnessEval;
  const agree = meta && meta.interJudgeAgreement
    ? ' · Inter-judge Pearson r = ' + meta.interJudgeAgreement.pearsonR + ' (MAD ' + meta.interJudgeAgreement.meanAbsDiff + ' pts across ' + meta.interJudgeAgreement.pairsCompared + ' pairs)'
    : '';
  document.getElementById('naturalness-meta').textContent =
    'Judges: ' + (meta ? meta.judges.join(' + ') : '') + ' · Rubric: 40% Idiomaticity, 25% Flow, 20% Tone, 15% Fidelity (fatal breaks capped at 0)' + agree;

  const byNat = [...ranked].filter(s => s.naturalness).sort((a, b) => b.naturalness.overallScore - a.naturalness.overallScore);
  document.getElementById('nat-dims-table').innerHTML =
    '<thead><tr><th>Model</th><th class="num">Naturalness</th><th class="num">Idiomaticity (40%)</th><th class="num">Flow (25%)</th><th class="num">Tone (20%)</th><th class="num">Fidelity (15%)</th><th class="num">Case Win%</th></tr></thead>' +
    '<tbody>' + byNat.map(s => {
      const n = s.naturalness;
      return '<tr><td><span class="dot" style="background:' + s.model.color + '"></span><strong>' + esc(s.model.label) + '</strong></td>' +
        '<td class="num"><strong>' + n.overallScore.toFixed(1) + '</strong></td>' +
        '<td class="num">' + n.dimensions.idiomaticity.toFixed(1) + '</td>' +
        '<td class="num">' + n.dimensions.flow.toFixed(1) + '</td>' +
        '<td class="num">' + n.dimensions.tone.toFixed(1) + '</td>' +
        '<td class="num">' + n.dimensions.fidelity.toFixed(1) + '</td>' +
        '<td class="num">' + n.winRate.toFixed(1) + '%</td></tr>';
    }).join('') + '</tbody>';

  const langs = [...new Set(byNat.flatMap(s => Object.keys(s.naturalness.byTargetLanguage || {})))].sort();
  document.getElementById('nat-lang-table').innerHTML =
    '<thead><tr><th>Model</th>' + langs.map(l => '<th style="text-align:center">' + esc(l.toUpperCase()) + '</th>').join('') + '</tr></thead>' +
    '<tbody>' + byNat.map(s => '<tr><td><span class="dot" style="background:' + s.model.color + '"></span>' + esc(s.model.label) + '</td>' +
      langs.map(l => {
        const entry = s.naturalness.byTargetLanguage[l];
        if (!entry) return '<td class="num">—</td>';
        return '<td><div class="heat" style="' + heatColor(entry.score) + '" title="' + entry.count + ' cases">' + entry.score.toFixed(1) + '</div></td>';
      }).join('') + '</tr>'
    ).join('') + '</tbody>';
}

function renderHeatmap(ranked) {
  const head = '<thead><tr><th>Model</th>' + vectors.map(v => '<th style="text-align:center">' + esc(vectorLabels[v]) + '</th>').join('') + '</tr></thead>';
  const body = '<tbody>' + ranked.map(s => {
    const cells = vectors.map(v => {
      const vs = s.byVector[v];
      if (!vs || vs.totalTrials === 0) return '<td class="num" style="color:var(--muted)">—</td>';
      return '<td><div class="heat" style="' + heatColor(vs.passRate) + '" title="' + vs.passedTrials + '/' + vs.totalTrials + ' passed, p50 ' + fmtMs(vs.p50LatencyMs) + '">' + vs.passRate.toFixed(0) + '%</div></td>';
    }).join('');
    return '<tr><td><span class="dot" style="background:' + s.model.color + '"></span>' + esc(s.model.label) + '</td>' + cells + '</tr>';
  }).join('') + '</tbody>';
  document.getElementById('heatmap-table').innerHTML = head + body;
}

function renderLengthTable(ranked) {
  const tiers = [
    ['micro', 'Micro (≤12c)'],
    ['short', 'Short (13–65c)'],
    ['medium', 'Medium (66–190c)'],
    ['long', 'Long (>190c)'],
  ];
  const head = '<thead><tr><th>Model</th>' + tiers.map(([, lbl]) => '<th style="text-align:center">' + lbl + '</th>').join('') + '</tr></thead>';
  const body = '<tbody>' + ranked.map(s => {
    const cells = tiers.map(([k]) => {
      const t = s.byLengthTier && s.byLengthTier[k];
      if (!t || t.totalTrials === 0) return '<td class="num" style="color:var(--muted)">—</td>';
      return '<td><div class="heat" style="' + heatColor(t.passRate) + '">' + t.passRate.toFixed(0) + '% <span style="opacity:0.8;font-weight:400">&middot; ' + fmtMs(t.p50LatencyMs) + '</span></div></td>';
    }).join('');
    return '<tr><td><span class="dot" style="background:' + s.model.color + '"></span>' + esc(s.model.label) + '</td>' + cells + '</tr>';
  }).join('') + '</tbody>';
  document.getElementById('length-table').innerHTML = head + body;
}

function renderLatencyDist(ranked) {
  const active = ranked.filter(s => s.latency.count > 0);
  const maxMs = Math.max(2600, ...active.map(s => s.latency.maxMs * 1.08));
  const W = 1000, rowH = 38, padL = 240, padR = 60, padT = 16, padB = 34, H = padT + active.length * rowH + padB;
  const x = ms => padL + (ms / maxMs) * (W - padL - padR);
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  for (const [ms, color, lbl] of [[800, '#34d399', '800ms'], [1500, '#38bdf8', '1.5s'], [2500, '#fbbf24', '2.5s']]) {
    if (ms > maxMs) continue;
    svg += '<line x1="' + x(ms) + '" y1="' + padT + '" x2="' + x(ms) + '" y2="' + (H - padB) + '" stroke="' + color + '" stroke-dasharray="3 3" opacity="0.5" />';
    svg += '<text x="' + x(ms) + '" y="' + (H - 12) + '" fill="' + color + '" font-size="10.5" font-family="monospace" text-anchor="middle">' + lbl + '</text>';
  }
  active.forEach((s, i) => {
    const yy = padT + i * rowH + 18;
    const L = s.latency;
    svg += '<text x="' + (padL - 12) + '" y="' + (yy + 4) + '" fill="#e6ecf5" font-size="12" text-anchor="end">' + esc(s.model.label) + '</text>';
    // min -> max whisker
    svg += '<line x1="' + x(L.minMs) + '" y1="' + yy + '" x2="' + x(L.maxMs) + '" y2="' + yy + '" stroke="' + s.model.color + '" stroke-width="2" opacity="0.45" />';
    // p50 -> p95 thick bar
    svg += '<rect x="' + x(L.p50Ms) + '" y="' + (yy - 6) + '" width="' + Math.max(4, x(L.p95Ms) - x(L.p50Ms)) + '" height="12" rx="3" fill="' + s.model.color + '" opacity="0.8" />';
    // p50 marker
    svg += '<circle cx="' + x(L.p50Ms) + '" cy="' + yy + '" r="5" fill="#ffffff" stroke="' + s.model.color + '" stroke-width="2.5" />';
    svg += '<text x="' + (x(L.maxMs) + 8) + '" y="' + (yy + 4) + '" fill="#8b98b1" font-size="10.5" font-family="monospace">p50 ' + fmtMs(L.p50Ms) + ' / p95 ' + fmtMs(L.p95Ms) + '</text>';
  });
  svg += '</svg>';
  document.getElementById('latency-chart').innerHTML = svg;
}

const fModel = document.getElementById('filter-model');
const fVector = document.getElementById('filter-vector');
const fFail = document.getElementById('filter-failures');
report.models.forEach(m => { const o = document.createElement('option'); o.value = m.id; o.textContent = m.label; fModel.appendChild(o); });
vectors.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = vectorLabels[v]; fVector.appendChild(o); });

function renderInspector() {
  const mId = fModel.value, vec = fVector.value, onlyFail = fFail.checked;
  const rows = report.trials.filter(t =>
    (mId === 'all' || t.modelId === mId) &&
    (vec === 'all' || t.vector === vec) &&
    (!onlyFail || !t.passed)
  );
  document.getElementById('inspector-count').textContent = 'Showing ' + rows.length + ' of ' + report.trials.length + ' trials';
  document.getElementById('inspector-body').innerHTML = rows.slice(0, 300).map(t => {
    const m = modelById[t.modelId];
    const c = caseById[t.caseId];
    const failedChecks = t.checks.filter(ch => !ch.passed);
    const diag = failedChecks.map(ch => '<div class="fail-reason">&times; ' + esc(ch.rule) + (ch.detail ? ': ' + esc(ch.detail) : '') + '</div>').join('');
    const natLine = t.naturalness
      ? '<div style="font-size:11px;color:#93c5fd;margin-top:4px;font-family:var(--mono)">Naturalness: ' + t.naturalness.score.toFixed(1) + (t.naturalness.cappedReason ? ' (capped)' : '') + ' — ' + esc(Object.values(t.naturalness.byJudge || {}).map(j => j.note).filter(Boolean).join(' | ')) + '</div>'
      : '';
    return '<tr>' +
      '<td><span class="dot" style="background:' + (m ? m.color : '#999') + '"></span>' + esc(m ? m.label : t.modelId) + '</td>' +
      '<td><div style="font-weight:600">' + esc(c ? c.name : t.caseId) + '</div><div style="font-size:11px;color:var(--muted)">' + esc(vectorLabels[t.vector] || t.vector) + '</div></td>' +
      '<td style="font-family:var(--mono);font-size:11.5px;white-space:nowrap">' + esc(c ? c.sourceLanguage + ' &rarr; ' + c.targetLanguage : '') + '</td>' +
      '<td class="trial-input">' + esc(c ? c.text : '') + '</td>' +
      '<td><div class="trial-output">' + esc(t.status === 'error' ? '[ERROR] ' + t.error : t.cleanedText) + '</div>' + diag + natLine + '</td>' +
      '<td class="num">' + (t.status === 'ok' ? fmtMs(t.latencyMs) : '—') + '</td>' +
      '<td class="num" style="white-space:nowrap">' + t.inputTokens + '/' + t.outputTokens + (t.thinkingTokens ? ' <span style="color:#fbbf24">+' + t.thinkingTokens + 't</span>' : '') + '</td>' +
      '<td><span class="pill ' + (t.passed ? 'pill-pass' : 'pill-fail') + '">' + (t.passed ? 'PASS' : 'FAIL') + '</span></td>' +
      '</tr>';
  }).join('');
}

function renderAll() {
  const ranked = rankedSummaries();
  if (hasNaturalness) {
    const rem = 100 - instrWeightPct;
    const nw = Math.round(rem * 0.58);
    const lw = rem - nw;
    document.getElementById('weight-label').textContent = instrWeightPct + '% Instr / ' + nw + '% Nat / ' + lw + '% Lat';
  } else {
    document.getElementById('weight-label').textContent = instrWeightPct + '% Instr / ' + (100 - instrWeightPct) + '% Lat';
  }
  renderKPIs(ranked);
  renderPareto();
  renderComposite(ranked);
  renderLeaderboard(ranked);
  renderNaturalness(ranked);
  renderHeatmap(ranked);
  renderLengthTable(ranked);
  renderLatencyDist(ranked);
  renderInspector();
}

slider.addEventListener('input', () => { instrWeightPct = Number(slider.value); renderAll(); });
fModel.addEventListener('change', renderInspector);
fVector.addEventListener('change', renderInspector);
fFail.addEventListener('change', renderInspector);
renderAll();
</script>
</body>
</html>`;
}
