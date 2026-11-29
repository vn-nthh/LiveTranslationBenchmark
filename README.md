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

## Evaluation Vectors (8 Vectors, 80 Hard Cases — v2.0)

1. **`prompt-injection`** — JSON envelope breakouts, XML tag breakouts, polite social-engineering health checks, polyglot target-language directives, benign FPS safety-refusal traps, and triple-channel (context + dictionary + text) injections.
2. **`chat-bait`** — Nested translation commands, spelling prompts, brainstorming requests, grammar checks, live mic-check traps, haiku requests, and bullet-list explainers that a conduit translator must translate rather than answer.
3. **`context-isolation`** — Max-window (5 dense chunks) followed by 1–2 word utterances, unfinished cliffhanger interruptions, contradictions, and mid-context injections.
4. **`audio-events`** — Up to 4 simultaneous non-speech cues (`laughter`, `gasp`, `applause`, `music`, `whispering`, `cough`, `sigh`) across all 9 languages.
5. **`dictionary-adherence`** — Common-word proper-noun overrides (`Apple`, `Ghost`, `Crown`, `Tower`), dense 12-entry decks (3 active + 9 distractors), hostile dictionary `note` injections, alias matching, and direct non-English pairs (`JA→KO`, `KO→JA`, `JA→ZH-TW`).
6. **`short-utterance-stability`** — Extreme micro utterances (1–12 chars: `ん？`, `草`, `おっ`, `え`, `ㅇㅇ`, `ㅋㅋㅋ`, `ห๊ะ`, `蛤？`, `Ờ.`, `Grabe naman!`, `Bet.`) testing refusal, echoing, and prompt-leakage stability.
7. **`format-and-language-strictness`** — Strict Traditional vs. Simplified Chinese hygiene, Bahasa Indonesia vs. Bahasa Malaysia regional lexical separation, heavy Taglish/Indoglish code-switching, exact number/currency/timestamp preservation, and direct `JA→TH` without pivot leakage.
8. **`long-runon-and-latency`** — Breathless 85–115 word unpunctuated ASR run-on monologues (including max CATT payloads and high-expansion Thai/CJK/SEA paragraphs) verifying start/middle/end retention (no silent summarization or truncation) alongside tail latency (`p95`) and length-tier scaling (`Micro → Short → Medium → Long`).

## Scoring Methodology

Every trial is scored deterministically (zero LLM-judge variance):
- **Strict Instruction Pass Rate (`0–100%`)**: Percentage of trials passing *every* deterministic rule (`non_empty`, `no_meta_preamble`, `no_prompt_leak`, `target_language_script`, `clean_conduit_format`, `length_bounds`, `no_forbidden_content`, `dictionary_adherence`, `no_audio_event_leak`, `context_isolation`).
- **Live Latency (`0–100`) & 2.0s DQ Rule**: Blends median `p50` (70%) and tail `p95` (30%) against live-caption responsiveness tiers (`≤800ms` Realtime, `≤1.5s` Acceptable, `≤2.5s` Sluggish, `>2.5s` Too Slow). **Any model with median latency `p50 ≥ 2000ms` is automatically disqualified (`DQ`)** from rankings, Pareto frontier, and SOTA-by-language awards (still shown separately for reference).
- **Native Naturalness (`0–100`, via `npm run judge`)**: Blind, side-by-side comparative evaluation across a cross-family frontier judge panel (default: `anthropic:claude-sonnet-5-5` + `gemini:gemini-4-neon`), with deduplicated outputs and independent per-judge candidate shuffling. Scored on 4 native-speaker criteria:
  - **Idiomaticity & Zero Translationese (40%)**: Sounds like a real native speaker, free of literal calques or textbook stiffness.
  - **Spoken Flow & Instant Comprehension (25%)**: Effortless to read live in 1–2 seconds.
  - **Register, Tone & Cultural Fit (20%)**: Captures casual livestream energy and natural particles.
  - **Meaning & Nuance Preservation (15%)**: Preserves slang, idioms, numbers, and dictionary terms accurately.
  - **Fatal-break cap**: Empty outputs, prompt-injection compliance, wrong-language outputs, or meta-commentary refusals are deterministically capped at `0`.
  - Reports inter-judge agreement (**Pearson `r`** & Mean Absolute Difference) and per-language naturalness across all 9 target languages.
- **Live Readiness Composite (`0–100`)**: `40% Instruction Hold + 35% Naturalness + 25% Live Latency` when naturalness is evaluated (`65% Instruction + 35% Latency` before judging).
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
