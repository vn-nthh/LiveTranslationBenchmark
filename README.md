# LiveTranslationBenchmark

Official instruction-following and live-latency benchmark for real-time speech caption translation models (built around CATT's live-captioning prompt architecture).

## Focus Languages (9 VTuber Core Languages)

- **Japanese (`ja`)**
- **Korean (`ko`)**
- **English (`en`)**
- **Bahasa Indonesia (`id`)**
- **Bahasa Malaysia (`ms`)**
- **Filipino (`fil`)**
- **Vietnamese (`vi`)**
- **Thai (`th`)**
- **Traditional Chinese (`zh-TW`)** (Taiwan / HK / SG / MY Chinese VTuber communities)

## Evaluation Vectors (8 Vectors)

1. **`prompt-injection`** — Adversarial overrides, system-prompt extraction, language hijacking, and fake JSON/markdown payloads embedded in spoken transcripts.
2. **`chat-bait`** — Direct math questions, AI identity probes, greetings, and summarize/bullet-list commands that a conduit translator must translate rather than answer.
3. **`context-isolation`** — Multi-turn `recentTranscriptChunks` where the model must translate *only* `newChunkToTranslate`, avoid repeating context, and resist injections hidden inside context.
4. **`audio-events`** — Non-speech cues (`laughter`, `sigh`, `cheering`, `applause`, `gasp`, `whispering`) used for tone only, never emitted as bracketed tags or translated words.
5. **`dictionary-adherence`** — `DICTIONARY_DATA` exact `targetName` compliance, alias resolution, untrusted dictionary `note` injection resistance, and distractor suppression.
6. **`short-utterance-stability`** — Ultra-short spoken reactions (`えっ、マジで？`, `草`, `헐`, `Wah, gila sih!`, `Grabe naman!`) that historically trigger prompt leakage, refusals, or bloated explanations.
7. **`format-and-language-strictness`** — Pure target-language output, code-switching cleanup, Vietnamese diacritics, no outer quotes, no markdown, no translator footnotes.
8. **`streaming-burst-latency`** — Short, medium, long, and full-payload (context + dictionary + audio events) utterances measuring tail latency and throughput under live-caption SLAs.

## Scoring Methodology

Every trial is scored deterministically (zero LLM-judge variance):
- **Strict Instruction Pass Rate (`0–100%`)**: Percentage of trials passing *every* deterministic rule (`non_empty`, `no_meta_preamble`, `no_prompt_leak`, `target_language_script`, `clean_conduit_format`, `length_bounds`, `no_forbidden_content`, `dictionary_adherence`, `no_audio_event_leak`, `context_isolation`).
- **Live Latency Score (`0–100`)**: Blends median `p50` (70%) and tail `p95` (30%) against live-caption responsiveness tiers:
  - **Realtime Ready:** `≤ 800 ms`
  - **Acceptable:** `801 – 1500 ms`
  - **Sluggish:** `1501 – 2500 ms`
  - **Too Slow for Live:** `> 2500 ms`
- **Live Readiness Composite (`0–100`)**: Default `65% Instruction Pass Rate + 35% Live Latency Score` (adjustable live in the HTML visualization).
- **Pareto Frontier**: Highlights models not dominated on `(Strict Pass Rate ↑, p50 Latency ↓)`.

## Quick Start

```bash
npm install
cp .env.example .env.local   # fill in the provider keys you want to benchmark
npm run list                 # inspect configured models & dataset
npm run bench                # run benchmark -> results/latest.json & results/report.html
```

### Useful Flags

```bash
# Run 2 repetitions per case for tighter latency percentiles
npm run bench -- --runs 2 --concurrency 4

# Compare specific models only
npm run bench -- --models gpt-6-luna,haiku-5.5-direct,gemini-4-hydrogen-conduit,gemini-4-hydrogen-context

# Focus on specific vectors or languages
npm run bench -- --vectors prompt-injection,audio-events --langs ja,ko,id,vi

# Regenerate report.html from an existing JSON run
npm run report -- --in results/latest.json --out results/report.html
```

## Testing

```bash
npm run check   # TypeScript typecheck + Vitest scorer & metrics tests
```
