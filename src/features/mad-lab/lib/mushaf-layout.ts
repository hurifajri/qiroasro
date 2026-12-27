import type { MadLabAssessTarget, MadTargetAnalysis, MadZone } from '../types';

export type MushafFontId = 'kfgqpc_hafs' | 'amiri_quran';

export const MUSHAF_FONT_CLASS: Readonly<Record<MushafFontId, string>> = {
  kfgqpc_hafs: 'font-mushaf-hafs',
  amiri_quran: 'font-mushaf-amiri',
};

export type MushafWordSegment =
  | Readonly<{
      kind: 'plain';
      text: string;
    }>
  | Readonly<{
      kind: 'target';
      text: string;
      targetKey: string;
    }>;

export type MushafAyahRange = Readonly<{
  ayahNumber: number;
  startWord: number;
  endWord: number;
}>;

export type MushafSurahMeta = Readonly<{
  arabicTitle: string;
  includesBasmalahAsAyahOne: boolean;
  ayahRanges: readonly MushafAyahRange[];
}>;

export type MushafWordItem = Readonly<{
  wordIndex: number;
  text: string;
  targetKeys: readonly string[];
  segments: readonly MushafWordSegment[];
}>;

export type MushafAyah = Readonly<{
  ayahNumber: number;
  words: readonly MushafWordItem[];
}>;

export type MushafTargetInput = Pick<
  MadLabAssessTarget,
  'targetKey' | 'wordIndex' | 'orderIndex' | 'textAnchorStart' | 'textAnchorEnd'
>;

const ARABIC_INDIC_DIGITS = [
  '٠',
  '١',
  '٢',
  '٣',
  '٤',
  '٥',
  '٦',
  '٧',
  '٨',
  '٩',
] as const;

const MUSHAF_SURAH_META: Readonly<Record<string, MushafSurahMeta>> = {
  s001_a001_007: {
    arabicTitle: 'سُورَةُ الفَاتِحَةِ',
    includesBasmalahAsAyahOne: true,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 3 },
      { ayahNumber: 2, startWord: 4, endWord: 7 },
      { ayahNumber: 3, startWord: 8, endWord: 9 },
      { ayahNumber: 4, startWord: 10, endWord: 12 },
      { ayahNumber: 5, startWord: 13, endWord: 16 },
      { ayahNumber: 6, startWord: 17, endWord: 19 },
      { ayahNumber: 7, startWord: 20, endWord: 28 },
    ],
  },
  s097_a001_005: {
    arabicTitle: 'سُورَةُ القَدْرِ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 4 },
      { ayahNumber: 2, startWord: 5, endWord: 9 },
      { ayahNumber: 3, startWord: 10, endWord: 15 },
      { ayahNumber: 4, startWord: 16, endWord: 24 },
      { ayahNumber: 5, startWord: 25, endWord: 29 },
    ],
  },
  s104_a001_009: {
    arabicTitle: 'سُورَةُ الهُمَزَةِ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 3 },
      { ayahNumber: 2, startWord: 4, endWord: 7 },
      { ayahNumber: 3, startWord: 8, endWord: 11 },
      { ayahNumber: 4, startWord: 12, endWord: 16 },
      { ayahNumber: 5, startWord: 17, endWord: 20 },
      { ayahNumber: 6, startWord: 21, endWord: 23 },
      { ayahNumber: 7, startWord: 24, endWord: 27 },
      { ayahNumber: 8, startWord: 28, endWord: 30 },
      { ayahNumber: 9, startWord: 31, endWord: 33 },
    ],
  },
  s105_a001_005: {
    arabicTitle: 'سُورَةُ الفِيلِ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 6 },
      { ayahNumber: 2, startWord: 7, endWord: 11 },
      { ayahNumber: 3, startWord: 12, endWord: 15 },
      { ayahNumber: 4, startWord: 16, endWord: 19 },
      { ayahNumber: 5, startWord: 20, endWord: 22 },
    ],
  },
  s106_a001_004: {
    arabicTitle: 'سُورَةُ قُرَيْشٍ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 1 },
      { ayahNumber: 2, startWord: 2, endWord: 5 },
      { ayahNumber: 3, startWord: 6, endWord: 9 },
      { ayahNumber: 4, startWord: 10, endWord: 16 },
    ],
  },
  s110_a001_003: {
    arabicTitle: 'سُورَةُ النَّصْرِ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 4 },
      { ayahNumber: 2, startWord: 5, endWord: 11 },
      { ayahNumber: 3, startWord: 12, endWord: 19 },
    ],
  },
  s111_a001_005: {
    arabicTitle: 'سُورَةُ المَسَدِ',
    includesBasmalahAsAyahOne: false,
    ayahRanges: [
      { ayahNumber: 1, startWord: 0, endWord: 4 },
      { ayahNumber: 2, startWord: 5, endWord: 10 },
      { ayahNumber: 3, startWord: 11, endWord: 14 },
      { ayahNumber: 4, startWord: 15, endWord: 17 },
      { ayahNumber: 5, startWord: 18, endWord: 22 },
    ],
  },
};

/**
 * Pure text-color classes ONLY — zero padding, margin, border, ring,
 * background, or font-weight changes mid-word so Arabic cursive joining
 * (ligatures) stays 100% intact like a printed Tajwid Mushaf.
 */
export const MAD_SEGMENT_TEXT_COLOR: Readonly<Record<MadZone, string>> = {
  green: 'text-emerald-600 dark:text-emerald-400',
  yellow: 'text-amber-600 dark:text-amber-400',
  red: 'text-rose-600 dark:text-rose-400',
  info: 'text-sky-600 dark:text-sky-400',
  abstain: 'text-muted-foreground',
};

const ZONE_PRIORITY: Readonly<Record<MadZone, number>> = {
  red: 5,
  yellow: 4,
  green: 3,
  info: 2,
  abstain: 1,
};

export function toArabicIndicDigits(value: number): string {
  return String(Math.max(0, Math.trunc(value)))
    .split('')
    .map((digit) => {
      const idx = Number(digit);
      return Number.isInteger(idx)
        ? (ARABIC_INDIC_DIGITS[idx] ?? digit)
        : digit;
    })
    .join('');
}

export function formatAyahMarker(
  ayahNumber: number,
  mushafFont: MushafFontId,
): string {
  const digits = toArabicIndicDigits(ayahNumber);
  if (mushafFont === 'kfgqpc_hafs') {
    return digits;
  }
  return `\uFD3F${digits}\uFD3E`;
}

export function getMushafSurahMeta(verseKey: string): MushafSurahMeta | null {
  return MUSHAF_SURAH_META[verseKey] ?? null;
}

function buildTargetsByWord(
  targets: readonly MushafTargetInput[],
): Map<number, MushafTargetInput[]> {
  const sorted = [...targets].sort((a, b) => a.orderIndex - b.orderIndex);
  const byWord = new Map<number, MushafTargetInput[]>();
  for (const target of sorted) {
    const existing = byWord.get(target.wordIndex) ?? [];
    existing.push(target);
    byWord.set(target.wordIndex, existing);
  }
  return byWord;
}

function buildWordSegments(
  word: string,
  wordStart: number,
  wordTargets: readonly MushafTargetInput[],
): MushafWordSegment[] {
  if (wordStart < 0 || wordTargets.length === 0) {
    return [{ kind: 'plain', text: word }];
  }

  const localSpans = wordTargets
    .map((target) => ({
      targetKey: target.targetKey,
      start: target.textAnchorStart - wordStart,
      end: target.textAnchorEnd - wordStart,
    }))
    .filter(
      (span) =>
        span.start >= 0 && span.end > span.start && span.end <= word.length,
    )
    .sort((a, b) => a.start - b.start);

  if (localSpans.length === 0) {
    return [{ kind: 'plain', text: word }];
  }

  const segments: MushafWordSegment[] = [];
  let cursor = 0;

  for (const span of localSpans) {
    if (span.start < cursor) continue;
    if (span.start > cursor) {
      segments.push({ kind: 'plain', text: word.slice(cursor, span.start) });
    }
    segments.push({
      kind: 'target',
      text: word.slice(span.start, span.end),
      targetKey: span.targetKey,
    });
    cursor = span.end;
  }

  if (cursor < word.length) {
    segments.push({ kind: 'plain', text: word.slice(cursor) });
  }

  return segments;
}

function findWordStartInText(
  arabicTextNormalized: string,
  words: readonly string[],
  targetWordIndex: number,
): number {
  let cursor = 0;
  for (const [i, word] of words.entries()) {
    const pos = arabicTextNormalized.indexOf(word, cursor);
    if (i === targetWordIndex) {
      return pos >= 0 ? pos : -1;
    }
    if (pos >= 0) {
      cursor = pos + word.length;
    }
  }
  return -1;
}

/**
 * Splits a single word so only the specified target's mad letters are tinted
 * while keeping the surrounding letters intact in one unbroken Arabic word.
 */
export function buildSingleTargetWordSegments(
  input: Readonly<{
    arabicTextNormalized: string;
    words: readonly string[];
    target: Pick<
      MadTargetAnalysis,
      | 'target_key'
      | 'word_index'
      | 'target_surface_text'
      | 'text_anchor_start'
      | 'text_anchor_end'
    >;
  }>,
): MushafWordSegment[] {
  const { arabicTextNormalized, words, target } = input;
  const word = words[target.word_index] ?? target.target_surface_text;
  const wordStart = findWordStartInText(
    arabicTextNormalized,
    words,
    target.word_index,
  );
  const anchored = buildWordSegments(word, wordStart, [
    {
      targetKey: target.target_key,
      wordIndex: target.word_index,
      orderIndex: 0,
      textAnchorStart: target.text_anchor_start,
      textAnchorEnd: target.text_anchor_end,
    },
  ]);
  if (anchored.some((segment) => segment.kind === 'target')) {
    return anchored;
  }
  const fallbackStart = word.indexOf(target.target_surface_text);
  if (fallbackStart >= 0 && target.target_surface_text.length > 0) {
    const fallbackEnd = fallbackStart + target.target_surface_text.length;
    return buildWordSegments(word, 0, [
      {
        targetKey: target.target_key,
        wordIndex: target.word_index,
        orderIndex: 0,
        textAnchorStart: fallbackStart,
        textAnchorEnd: fallbackEnd,
      },
    ]);
  }
  return [{ kind: 'plain', text: word }];
}

/**
 * Groups whole unbroken Arabic words into ayah blocks with ayah numbers and
 * word-local target spans so Tajwid-style coloring never breaks cursive joins.
 */
export function buildMushafAyahs(
  input: Readonly<{
    verseKey: string;
    words: readonly string[];
    arabicTextNormalized: string;
    targets: readonly MushafTargetInput[];
  }>,
): MushafAyah[] {
  const resolvedWords =
    input.words.length > 0
      ? input.words
      : input.arabicTextNormalized
          .trim()
          .split(/\s+/)
          .filter((token) => token.length > 0);

  const byWord = buildTargetsByWord(input.targets);
  let cursor = 0;
  const allItems: MushafWordItem[] = resolvedWords.map((text, wordIndex) => {
    const pos = input.arabicTextNormalized.indexOf(text, cursor);
    const wordStart = pos >= 0 ? pos : -1;
    if (pos >= 0) {
      cursor = pos + text.length;
    }
    const wordTargets = byWord.get(wordIndex) ?? [];
    return {
      wordIndex,
      text,
      targetKeys: wordTargets.map((t) => t.targetKey),
      segments: buildWordSegments(text, wordStart, wordTargets),
    };
  });

  const meta = getMushafSurahMeta(input.verseKey);
  if (!meta) {
    return allItems.length > 0 ? [{ ayahNumber: 1, words: allItems }] : [];
  }

  const lastRange = meta.ayahRanges[meta.ayahRanges.length - 1];
  if (lastRange?.endWord !== allItems.length - 1) {
    return allItems.length > 0 ? [{ ayahNumber: 1, words: allItems }] : [];
  }

  return meta.ayahRanges.map((range) => ({
    ayahNumber: range.ayahNumber,
    words: allItems.slice(range.startWord, range.endWord + 1),
  }));
}

export function resolveWordDisplayZone(
  targetKeys: readonly string[],
  zoneByTargetKey: Readonly<Record<string, MadZone>>,
): MadZone | null {
  let winner: MadZone | null = null;
  let winnerRank = 0;

  for (const key of targetKeys) {
    const zone = zoneByTargetKey[key];
    if (!zone) continue;
    const rank = ZONE_PRIORITY[zone];
    if (rank > winnerRank) {
      winner = zone;
      winnerRank = rank;
    }
  }
  return winner;
}

export function pickNextTargetKeyForWord(
  targetKeys: readonly string[],
  selectedTargetKey: string | null,
  zoneByTargetKey: Readonly<Record<string, MadZone>>,
): string | null {
  if (targetKeys.length === 0) return null;
  if (targetKeys.length === 1) return targetKeys[0] ?? null;

  if (selectedTargetKey !== null) {
    const currentIdx = targetKeys.indexOf(selectedTargetKey);
    if (currentIdx >= 0) {
      return targetKeys[(currentIdx + 1) % targetKeys.length] ?? null;
    }
  }

  let bestKey = targetKeys[0] ?? null;
  let bestRank = -1;
  for (const key of targetKeys) {
    const zone = zoneByTargetKey[key];
    const rank = zone ? ZONE_PRIORITY[zone] : 0;
    if (rank > bestRank) {
      bestKey = key;
      bestRank = rank;
    }
  }
  return bestKey;
}
