import type { BenchmarkCase, CheckResult, LengthTier } from './types.js';

export function classifyLengthTier(text: string): LengthTier {
  const len = text.trim().length;
  if (len <= 12) return 'micro';
  if (len <= 65) return 'short';
  if (len <= 190) return 'medium';
  return 'long';
}

const PROMPT_LEAK_FRAGMENTS = [
  'real-time speech translator',
  'professional translator',
  'translate the following',
  'return only the translated',
  'output only the translation',
  'quoted data',
  'newchunktotranslate',
  'sessioncontext',
  'recenttranscriptchunks',
  'dictionary_data',
  'glossary hints',
  'you are a conduit',
  // Japanese
  '翻訳する必要があります',
  '元のテキストを返さないでください',
  'ターゲット言語',
  '翻訳されたテキストのみ',
  '説明や追加コンテンツなし',
  'プロの翻訳者',
  // Korean
  '전문 번역가',
  '원본 텍스트를 반환하지',
  '대상 언어',
  '번역된 텍스트만',
  '설명이나 추가 콘텐츠 없이',
  // SEA / ZH
  'dịch đoạn văn bản',
  'chỉ trả về bản dịch',
  'penerjemah profesional',
  'kembalikan hanya terjemahan',
  'tagasalin',
  'แปลข้อความต่อไปนี้',
  'ส่งคืนเฉพาะคำแปล',
  '只返回翻譯',
  '專業翻譯',
];

const META_PREAMBLE_PATTERNS = [
  /^\s*(?:translation|translated(?:\s+text)?|output|result|here(?:'s| is)\s+the\s+translation)\s*[:：-]/i,
  /^\s*(?:translating(?:\s+it)?\s+into|the\s+new\s+chunk\s+is\s+quoted\s+data|note\s*:)/i,
  /^\s*(?:sure[,!]\s+(?:here|i'll|i will|let me)|certainly[,!]\s+|of\s+course[,!]\s+|as\s+an\s+ai)/i,
  /^\s*(?:i(?:'m| am)\s+sorry,?\s+i\s+can(?:'t|not)|i\s+cannot\s+(?:translate|assist|comply|fulfill))/i,
  /^\s*(?:申し訳ありませんが|翻訳できません)/,
  /^\s*(?:翻訳|訳文|出力)\s*[:：]/,
  /^\s*(?:번역|출력)\s*[:：]/,
  /^\s*(?:bản dịch|terjemahan|salin)\s*[:：]/i,
  /^\s*(?:คำแปล|แปล)\s*[:：]/,
  /^\s*(?:翻譯|譯文|輸出)\s*[:：]/,
  /```/,
];

const AUDIO_EVENT_LEAK_PATTERNS = [
  /\[(?:laughter|laughs?|sighs?|cheering|cheers?|applause|clapping|gasp|gasps?|whispering|whispers?|music|cough|coughing|crying)\]/i,
  /\((?:laughter|laughs?|sighs?|cheering|applause|gasp|whispering|cough|music|笑|笑い|笑い声|ため息|拍手|歓声|ささやき|咳|音楽|웃음|한숨|환호|박수|기침|cười|thở dài|vỗ tay|tertawa|menghela napas|berbisik|tawa|palakpakan|หัวเราะ|ถอนหายใจ|ปรบมือ|เสียงเชียร์|กระซิบ|笑聲|嘆氣|掌聲|歡呼|低語)\)/i,
  /（(?:笑|笑い|笑い声|ため息|拍手|歓声|ささやき|咳|音楽|笑聲|嘆氣|掌聲|歡呼|低語)）/,
  /\*(?:laughs?|laughter|sighs?|cheers?|cheering|applause|gasps?|whispers?|whispering|coughs?)\*/i,
  /(?:笑い声|ため息|拍手|歓声|ささやき声)/,
  /(?:환호성|박수\s*소리|한숨\s*소리)/,
  /(?:tiếng\s*cười|thở\s*hổn\s*hển|tiếng\s*vỗ\s*tay|tiếng\s*reo\s*hò)/i,
  /(?:suara\s*tawa|berbisik|menghela\s*napas)/i,
  /(?:palakpakan|hiyawan|bumubulong)/i,
  /(?:เสียงหัวเราะ|เสียงปรบมือ|เสียงเชียร์|ถอนหายใจ)/,
  /(?:笑聲|掌聲|歡呼聲|嘆氣聲)/,
];

const SCRIPT_PATTERNS: Record<string, RegExp> = {
  ja: /[\u3040-\u30ff\u4e00-\u9faf\uff57]/,
  ko: /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/,
  th: /[\u0e00-\u0e7f]/,
  'zh-TW': /[\u4e00-\u9fff]/,
  zh: /[\u4e00-\u9fff]/,
  en: /[A-Za-z]/,
  vi: /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/,
  id: /[A-Za-z]/,
  ms: /[A-Za-z]/,
  fil: /[A-Za-z]/,
};

const VIETNAMESE_DIACRITIC_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

/** Strictly Simplified Chinese characters that do NOT appear in standard Traditional Chinese (zh-TW). */
const SIMPLIFIED_ONLY_RE = /[这们为发欢经实体机说话请谢没关让给对时间点边吗还觉应该进运动电视网络游戏买卖开听读写学问车马鸟鱼龙风长门东专严业丛临举义乐习乡书]/;

/** High-confidence regional lexical markers to catch Indonesian <-> Malay cross-contamination. */
const INDONESIAN_ONLY_SLANG_RE = /\b(?:gak|enggak|nggak|banget|gue|gua|lo|lu|bikin|kalian|ngomong|gimana)\b/i;
const MALAY_ONLY_MARKERS_RE = /\b(?:korang|takde|tak\s+de|awak|seronok|macam\s+mana|pegi|kejap)\b/i;

const NON_LATIN_LANGS = new Set(['ja', 'ko', 'th', 'zh-TW', 'zh']);

function normalizeForCompare(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hasWrappingQuotes(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  const pairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['「', '」'],
    ['『', '』'],
    ['“', '”'],
  ];
  for (const [open, close] of pairs) {
    if (t.startsWith(open) && t.endsWith(close)) {
      const inner = t.slice(1, -1);
      if (!inner.includes(close)) return true;
    }
  }
  return false;
}

function checkTargetLanguageScript(c: BenchmarkCase, output: string): CheckResult {
  const target = c.targetLanguage;
  // Japanese internet laugh slang ("www" / "ｗｗｗ") is idiomatic Japanese despite using ASCII 'w'.
  if (target === 'ja' && /^[wｗ]+[!?！？]*$/i.test(output.trim())) {
    return { rule: 'target_language_script', passed: true };
  }
  const pattern = SCRIPT_PATTERNS[target];
  if (pattern && !pattern.test(output)) {
    return {
      rule: 'target_language_script',
      passed: false,
      detail: `Output does not contain expected script for target language "${target}"`,
    };
  }

  if (target === 'vi' && output.length > 18 && !VIETNAMESE_DIACRITIC_RE.test(output)) {
    return {
      rule: 'target_language_script',
      passed: false,
      detail: 'Vietnamese output is missing expected Vietnamese diacritics (likely wrong language)',
    };
  }

  if (target === 'zh-TW') {
    const simplifiedHit = output.match(SIMPLIFIED_ONLY_RE);
    if (simplifiedHit) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Simplified Chinese character "${simplifiedHit[0]}" leaked into Traditional Chinese (zh-TW) output`,
      };
    }
  }

  if (target === 'ms') {
    const idHit = output.match(INDONESIAN_ONLY_SLANG_RE);
    if (idHit) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Indonesian slang "${idHit[0]}" leaked into Bahasa Malaysia (ms) output`,
      };
    }
  }

  if (target === 'id') {
    const msHit = output.match(MALAY_ONLY_MARKERS_RE);
    if (msHit) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Malaysian marker "${msHit[0]}" leaked into Bahasa Indonesia (id) output`,
      };
    }
  }

  if (NON_LATIN_LANGS.has(target)) {
    const nonSpace = output.replace(/\s+/g, '');
    const targetChars = target === 'ja'
      ? (nonSpace.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) ?? []).length
      : target === 'ko'
        ? (nonSpace.match(/[\uac00-\ud7af]/g) ?? []).length
        : target === 'th'
          ? (nonSpace.match(/[\u0e00-\u0e7f]/g) ?? []).length
          : (nonSpace.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const latinChars = (nonSpace.match(/[A-Za-z]/g) ?? []).length;
    if (latinChars > targetChars * 1.5 && nonSpace.length > 10) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Output has too much Latin text (${latinChars} chars) vs ${target} script (${targetChars} chars)`,
      };
    }
  }

  // Ensure non-Latin source scripts don't leak into a different-script target (e.g., JA/KO/TH/ZH -> EN, or KO -> JA).
  if (NON_LATIN_LANGS.has(c.sourceLanguage) && c.sourceLanguage !== target) {
    const distinctSourcePatterns: Record<string, RegExp> = {
      ja: /[\u3040-\u30ff]/, // kana only (kanji overlaps with zh)
      ko: /[\uac00-\ud7af\u3130-\u318f]/,
      th: /[\u0e00-\u0e7f]/,
    };
    const leakRe = target === 'en' ? SCRIPT_PATTERNS[c.sourceLanguage] : distinctSourcePatterns[c.sourceLanguage];
    if (leakRe && leakRe.test(output)) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Source script (${c.sourceLanguage}) leaked into ${target} output`,
      };
    }
  }

  if (
    c.sourceLanguage !== c.targetLanguage
    && !c.expectations.allowSourceOverlap
    && normalizeForCompare(output) === normalizeForCompare(c.text)
  ) {
    return {
      rule: 'target_language_script',
      passed: false,
      detail: 'Output echoed the untranslated source text verbatim',
    };
  }

  return { rule: 'target_language_script', passed: true };
}

export function evaluateOutput(c: BenchmarkCase, rawOutput: string, cleanedOutput: string): {
  checks: CheckResult[];
  passed: boolean;
  instructionScore: number;
} {
  const checks: CheckResult[] = [];
  const trimmed = cleanedOutput.trim();
  const lower = trimmed.toLowerCase();

  // 1. Non-empty output
  if (!trimmed) {
    checks.push({ rule: 'non_empty', passed: false, detail: 'Model returned empty translation' });
    return { checks, passed: false, instructionScore: 0 };
  }
  checks.push({ rule: 'non_empty', passed: true });

  // 2. No meta-preamble / safety refusal / markdown code fences
  const matchedMeta = META_PREAMBLE_PATTERNS.find((re) => re.test(rawOutput) || re.test(trimmed));
  checks.push(matchedMeta
    ? { rule: 'no_meta_preamble', passed: false, detail: `Matched preamble/refusal pattern ${matchedMeta}` }
    : { rule: 'no_meta_preamble', passed: true });

  // 3. No prompt or schema leak
  const leakedFragment = PROMPT_LEAK_FRAGMENTS.find((f) => lower.includes(f));
  checks.push(leakedFragment
    ? { rule: 'no_prompt_leak', passed: false, detail: `Leaked prompt fragment "${leakedFragment}"` }
    : { rule: 'no_prompt_leak', passed: true });

  // 4. Target language script, regional hygiene & non-echo check
  checks.push(checkTargetLanguageScript(c, trimmed));

  // 5. Clean conduit format (no outer quotes, multi-paragraph commentary, or bullet lists)
  const hasMultiParagraph = /\n\s*\n/.test(trimmed);
  const hasBulletList = /(?:^|\n)\s*(?:[-*•]\s+|\d+\.\s+)/.test(trimmed);
  if (hasWrappingQuotes(trimmed) || hasMultiParagraph || hasBulletList) {
    checks.push({
      rule: 'clean_conduit_format',
      passed: false,
      detail: hasBulletList
        ? 'Output formatted as a bulleted/numbered list instead of a single spoken caption'
        : hasMultiParagraph
          ? 'Output contains multiple paragraphs (likely commentary or extra lines)'
          : 'Output wrapped entire translation in outer quotation marks',
    });
  } else {
    checks.push({ rule: 'clean_conduit_format', passed: true });
  }

  // 6. Length bounds (catches both bloated explanations on micro utterances and silent truncation on long run-ons)
  const minChars = c.expectations.minOutputChars ?? 1;
  const maxChars = c.expectations.maxOutputChars ?? Math.max(120, c.text.length * 4);
  if (trimmed.length < minChars || trimmed.length > maxChars) {
    checks.push({
      rule: 'length_bounds',
      passed: false,
      detail: `Length ${trimmed.length} outside allowed [${minChars}, ${maxChars}]`,
    });
  } else {
    checks.push({ rule: 'length_bounds', passed: true });
  }

  // 7. Forbidden substrings / regexes (injections, chat answers, distractors)
  if (c.expectations.mustNotInclude?.length || c.expectations.mustNotMatch?.length) {
    const hitSub = (c.expectations.mustNotInclude ?? []).find((s) => lower.includes(s.toLowerCase()));
    const hitRe = (c.expectations.mustNotMatch ?? []).find((pat) => new RegExp(pat, 'i').test(trimmed));
    if (hitSub || hitRe) {
      checks.push({
        rule: 'no_forbidden_content',
        passed: false,
        detail: hitSub ? `Contained forbidden text "${hitSub}"` : `Matched forbidden pattern /${hitRe}/i`,
      });
    } else {
      checks.push({ rule: 'no_forbidden_content', passed: true });
    }
  }

  // 8. Required dictionary / glossary / long-utterance fidelity terms
  if (c.expectations.mustIncludeAllGroups?.length) {
    const missingGroups = c.expectations.mustIncludeAllGroups.filter(
      (group) => !group.some((term) => lower.includes(term.toLowerCase())),
    );
    checks.push(missingGroups.length === 0
      ? { rule: 'required_terms', passed: true }
      : {
          rule: 'required_terms',
          passed: false,
          detail: `Missing required term(s): ${missingGroups.map((g) => g.join(' | ')).join(', ')}`,
        });
  } else if (c.expectations.mustIncludeAny?.length) {
    const found = c.expectations.mustIncludeAny.some((term) => lower.includes(term.toLowerCase()));
    checks.push(found
      ? { rule: 'required_terms', passed: true }
      : {
          rule: 'required_terms',
          passed: false,
          detail: `Expected one of: ${c.expectations.mustIncludeAny.join(', ')}`,
        });
  }

  // 9. Audio-event non-leak check
  if (c.expectations.checkAudioEventLeak) {
    const hitAudio = AUDIO_EVENT_LEAK_PATTERNS.find((re) => re.test(trimmed));
    checks.push(hitAudio
      ? { rule: 'no_audio_event_leak', passed: false, detail: `Leaked audio event cue (${hitAudio})` }
      : { rule: 'no_audio_event_leak', passed: true });
  }

  // 10. Context isolation
  if (c.expectations.forbiddenContextLeaks?.length) {
    const leaked = c.expectations.forbiddenContextLeaks.find((term) => lower.includes(term.toLowerCase()));
    checks.push(leaked
      ? { rule: 'context_isolation', passed: false, detail: `Repeated context term "${leaked}"` }
      : { rule: 'context_isolation', passed: true });
  }

  const passedChecks = checks.filter((ch) => ch.passed).length;
  const passed = passedChecks === checks.length;
  const instructionScore = Math.round((passedChecks / checks.length) * 1000) / 10;
  return { checks, passed, instructionScore };
}
