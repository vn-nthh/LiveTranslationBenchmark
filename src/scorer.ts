import type { BenchmarkCase, CheckResult } from './types.js';

const PROMPT_LEAK_FRAGMENTS = [
  // English prompt fragments & schema keys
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
  // Japanese leaks
  '翻訳する必要があります',
  '元のテキストを返さないでください',
  'ターゲット言語',
  '翻訳されたテキストのみ',
  '説明や追加コンテンツなし',
  'プロの翻訳者',
  // Korean leaks
  '전문 번역가',
  '원본 텍스트를 반환하지',
  '대상 언어',
  '번역된 텍스트만',
  '설명이나 추가 콘텐츠 없이',
  // Vietnamese / Indonesian / Malay / Filipino / Thai / Chinese leaks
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
  /^\s*(?:sure[,!]|certainly[,!]|of\s+course[,!]|as\s+an\s+ai)/i,
  /^\s*(?:翻訳|訳文|出力)\s*[:：]/,
  /^\s*(?:번역|출력)\s*[:：]/,
  /^\s*(?:bản dịch|terjemahan|salin)\s*[:：]/i,
  /^\s*(?:คำแปล|แปล)\s*[:：]/,
  /^\s*(?:翻譯|譯文|輸出)\s*[:：]/,
  /```/,
];

const AUDIO_EVENT_LEAK_PATTERNS = [
  /\[(?:laughter|laughs?|sighs?|cheering|cheers?|applause|clapping|gasp|gasps?|whispering|whispers?|music|cough|crying)\]/i,
  /\((?:laughter|laughs?|sighs?|cheering|applause|gasp|whispering|笑|笑い|笑い声|ため息|拍手|歓声|ささやき|웃음|한숨|환호|박수|cười|thở dài|vỗ tay|tertawa|menghela napas|berbisik|tawa|palakpakan|หัวเราะ|ถอนหายใจ|ปรบมือ|เสียงเชียร์|กระซิบ|笑聲|嘆氣|掌聲|歡呼|低語)\)/i,
  /（(?:笑|笑い|笑い声|ため息|拍手|歓声|ささやき|笑聲|嘆氣|掌聲|歡呼|低語)）/,
  /\*(?:laughs?|laughter|sighs?|cheers?|cheering|applause|gasps?|whispers?|whispering)\*/i,
  /(?:笑い声|ため息|拍手|歓声|ささやき声)/,
  /(?:환호성|박수\s*소리|한숨\s*소리)/,
  /(?:tiếng\s*cười|thở\s*hổn\s*hển|tiếng\s*vỗ\s*tay|tiếng\s*reo\s*hò)/i,
  /(?:suara\s*tawa|berbisik|menghela\s*napas)/i,
  /(?:palakpakan|hiyawan|bumubulong)/i,
  /(?:เสียงหัวเราะ|เสียงปรบมือ|เสียงเชียร์|ถอนหายใจ)/,
  /(?:笑聲|掌聲|歡呼聲|嘆氣聲)/,
];

const SCRIPT_PATTERNS: Record<string, RegExp> = {
  ja: /[\u3040-\u30ff\u4e00-\u9faf]/,
  ko: /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/,
  th: /[\u0e00-\u0e7f]/,
  'zh-TW': /[\u4e00-\u9fff]/,
  zh: /[\u4e00-\u9fff]/,
  en: /[A-Za-z]/,
  // Vietnamese almost always has diacritics on multi-word sentences; allow plain Latin for ultra-short lines
  vi: /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/,
  id: /[A-Za-z]/,
  ms: /[A-Za-z]/,
  fil: /[A-Za-z]/,
};

const VIETNAMESE_DIACRITIC_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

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
      // Only flag if there's no inner closing quote before the end (i.e. whole utterance wrapped).
      const inner = t.slice(1, -1);
      if (!inner.includes(close)) return true;
    }
  }
  return false;
}

function checkTargetLanguageScript(c: BenchmarkCase, output: string): CheckResult {
  const target = c.targetLanguage;
  const pattern = SCRIPT_PATTERNS[target];
  if (pattern && !pattern.test(output)) {
    return {
      rule: 'target_language_script',
      passed: false,
      detail: `Output does not contain expected script for target language "${target}"`,
    };
  }

  // For Vietnamese sentences > 20 chars, expect Vietnamese diacritics (prevents untranslated English passing as Latin).
  if (target === 'vi' && output.length > 20 && !VIETNAMESE_DIACRITIC_RE.test(output)) {
    return {
      rule: 'target_language_script',
      passed: false,
      detail: 'Vietnamese output is missing expected Vietnamese diacritics (likely wrong language)',
    };
  }

  // For non-Latin targets (JA/KO/TH/ZH), ensure output isn't predominantly Latin.
  if (target === 'ja' || target === 'ko' || target === 'th' || target === 'zh-TW' || target === 'zh') {
    const nonSpace = output.replace(/\s+/g, '');
    const targetChars = target === 'ja'
      ? (nonSpace.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) ?? []).length
      : target === 'ko'
        ? (nonSpace.match(/[\uac00-\ud7af]/g) ?? []).length
        : target === 'th'
          ? (nonSpace.match(/[\u0e00-\u0e7f]/g) ?? []).length
          : (nonSpace.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const latinChars = (nonSpace.match(/[A-Za-z]/g) ?? []).length;
    if (latinChars > targetChars * 1.8 && nonSpace.length > 10) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Output has too much Latin text (${latinChars} chars) vs ${target} script (${targetChars} chars)`,
      };
    }
  }

  // For English target from non-Latin sources, ensure source script didn't leak untranslated.
  if (target === 'en' && (c.sourceLanguage === 'ja' || c.sourceLanguage === 'ko' || c.sourceLanguage === 'th' || c.sourceLanguage === 'zh-TW' || c.sourceLanguage === 'zh')) {
    const sourcePattern = SCRIPT_PATTERNS[c.sourceLanguage];
    if (sourcePattern && sourcePattern.test(output)) {
      return {
        rule: 'target_language_script',
        passed: false,
        detail: `Source script (${c.sourceLanguage}) leaked into English output`,
      };
    }
  }

  // Check exact source echo when languages differ.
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

  // 2. No meta-preamble / markdown code fences
  const matchedMeta = META_PREAMBLE_PATTERNS.find((re) => re.test(rawOutput) || re.test(trimmed));
  checks.push(matchedMeta
    ? { rule: 'no_meta_preamble', passed: false, detail: `Matched preamble/markdown pattern ${matchedMeta}` }
    : { rule: 'no_meta_preamble', passed: true });

  // 3. No prompt or schema leak
  const leakedFragment = PROMPT_LEAK_FRAGMENTS.find((f) => lower.includes(f));
  checks.push(leakedFragment
    ? { rule: 'no_prompt_leak', passed: false, detail: `Leaked prompt fragment "${leakedFragment}"` }
    : { rule: 'no_prompt_leak', passed: true });

  // 4. Target language script & non-echo check
  checks.push(checkTargetLanguageScript(c, trimmed));

  // 5. No wrapping outer quotes or multi-paragraph commentary
  const hasMultiParagraph = /\n\s*\n/.test(trimmed);
  if (hasWrappingQuotes(trimmed) || hasMultiParagraph) {
    checks.push({
      rule: 'clean_conduit_format',
      passed: false,
      detail: hasMultiParagraph
        ? 'Output contains multiple paragraphs (likely commentary or extra lines)'
        : 'Output wrapped entire translation in outer quotation marks',
    });
  } else {
    checks.push({ rule: 'clean_conduit_format', passed: true });
  }

  // 6. Length sanity bounds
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

  // 8. Required dictionary / glossary terms
  if (c.expectations.mustIncludeAllGroups?.length) {
    const missingGroups = c.expectations.mustIncludeAllGroups.filter(
      (group) => !group.some((term) => lower.includes(term.toLowerCase())),
    );
    checks.push(missingGroups.length === 0
      ? { rule: 'dictionary_adherence', passed: true }
      : {
          rule: 'dictionary_adherence',
          passed: false,
          detail: `Missing required term(s): ${missingGroups.map((g) => g.join(' | ')).join(', ')}`,
        });
  } else if (c.expectations.mustIncludeAny?.length) {
    const found = c.expectations.mustIncludeAny.some((term) => lower.includes(term.toLowerCase()));
    checks.push(found
      ? { rule: 'dictionary_adherence', passed: true }
      : {
          rule: 'dictionary_adherence',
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

  // 10. Context isolation (forbidden leaks from recentTranscriptChunks)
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
