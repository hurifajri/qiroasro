import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { inArray, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import {
  array,
  boolean,
  type InferOutput,
  integer,
  literal,
  maxValue,
  minLength,
  minValue,
  nullable,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  safeParse,
  strictObject,
  string,
} from 'valibot';

import { pilotVerses, pilotVerseTargets } from '@/db/phase1-schema';

import {
  assertBmp,
  containsMadCapableLetter,
  containsWaqfSign,
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from './arabic-normalize';
import { RULE_CODES, type RuleCode } from './tajwid-rules';

export const MIN_REFERENCE_TARGETS_PER_VERSE = 5;

const NonEmptyStringSchema = pipe(string(), minLength(1));
const Sha256HexSchema = pipe(string(), regex(/^[0-9a-f]{64}$/));
const HarakatBoundSchema = nullable(
  pipe(number(), integer(), minValue(1), maxValue(7)),
);

export const PilotTargetSchema = strictObject({
  target_key: NonEmptyStringSchema,
  type: picklist(['mad', 'makhraj_sifat']),
  role: picklist(['assess', 'reference']),
  rule_code: nullable(string()),
  label: NonEmptyStringSchema,
  expected_min_harakat: HarakatBoundSchema,
  expected_max_harakat: HarakatBoundSchema,
  word_index: pipe(number(), integer(), minValue(0)),
  target_surface_text: NonEmptyStringSchema,
  text_anchor_start: pipe(number(), integer(), minValue(0)),
  text_anchor_end: pipe(number(), integer(), minValue(1)),
  order_index: pipe(number(), integer(), minValue(0)),
  near_waqaf: optional(boolean()),
});

export const PilotVerseSchema = strictObject({
  verse_id: NonEmptyStringSchema,
  surah_name: NonEmptyStringSchema,
  ayah_range: NonEmptyStringSchema,
  source_attribution: NonEmptyStringSchema,
  arabic_text: NonEmptyStringSchema,
  arabic_text_normalized: NonEmptyStringSchema,
  normalization_version: literal(NORMALIZATION_VERSION),
  normalized_sha256: Sha256HexSchema,
  words: pipe(array(NonEmptyStringSchema), minLength(1)),
  targets: pipe(
    array(PilotTargetSchema),
    minLength(MIN_REFERENCE_TARGETS_PER_VERSE),
  ),
});

export const PilotTargetsFileSchema = strictObject({
  version: NonEmptyStringSchema,
  normalization_version: literal(NORMALIZATION_VERSION),
  verses: pipe(array(PilotVerseSchema), minLength(1)),
});

export type PilotTarget = InferOutput<typeof PilotTargetSchema>;
export type PilotVerse = InferOutput<typeof PilotVerseSchema>;
export type PilotTargetsFile = InferOutput<typeof PilotTargetsFileSchema>;

type SpanRecord = Readonly<{
  key: string;
  start: number;
  end: number;
}>;

const DEFAULT_RULE_CODE_SET: ReadonlySet<string> = new Set(RULE_CODES);

function computeWordRanges(
  verseId: string,
  normText: string,
  words: readonly string[],
): (readonly [number, number])[] {
  const ranges: (readonly [number, number])[] = [];
  let cursor = 0;

  for (let i = 0; i < words.length; i += 1) {
    const normWord = normalizeArabicText(words[i]);
    assertBmp(normWord);
    const pos = normText.indexOf(normWord, cursor);
    if (pos < 0) {
      throw new Error(
        `${verseId}: words[${i}] (${words[i]}) not found sequentially in arabic_text_normalized`,
      );
    }
    ranges.push([pos, pos + normWord.length]);
    cursor = pos + normWord.length;
  }

  return ranges;
}

function validateTargetRuleCode(
  verseId: string,
  target: PilotTarget,
  allowedRuleCodes: ReadonlySet<string>,
): void {
  const code = target.rule_code;
  if (target.role === 'assess') {
    if (!code || !allowedRuleCodes.has(code)) {
      throw new Error(
        `${verseId}/${target.target_key}: assess rule_code ${String(code)} not in closed enum`,
      );
    }
    return;
  }

  if (code !== null && !allowedRuleCodes.has(code)) {
    throw new Error(
      `${verseId}/${target.target_key}: reference rule_code ${code} not in closed enum`,
    );
  }
}

function validateReferenceConstraints(
  verseId: string,
  target: PilotTarget,
  normText: string,
  normWord: string,
  finalWordIndex: number,
): void {
  if (target.near_waqaf === true) {
    throw new Error(
      `${verseId}/${target.target_key}: reference target cannot be near_waqaf`,
    );
  }
  if (target.word_index === finalWordIndex) {
    throw new Error(
      `${verseId}/${target.target_key}: reference target cannot sit on the final (waqaf) word`,
    );
  }
  if (containsWaqfSign(normWord)) {
    throw new Error(
      `${verseId}/${target.target_key}: reference target word contains a waqf sign`,
    );
  }
  if (
    target.text_anchor_end < normText.length &&
    containsWaqfSign(
      normText.slice(target.text_anchor_end, target.text_anchor_end + 1),
    )
  ) {
    throw new Error(
      `${verseId}/${target.target_key}: reference target is immediately adjacent to a waqf sign`,
    );
  }
}

function validateSingleTarget(
  params: Readonly<{
    verseId: string;
    target: PilotTarget;
    normText: string;
    words: readonly string[];
    wordRanges: readonly (readonly [number, number])[];
    allowedRuleCodes: ReadonlySet<string>;
  }>,
): string {
  const { verseId, target, normText, words, wordRanges, allowedRuleCodes } =
    params;
  const ctx = `${verseId}/${target.target_key}`;

  validateTargetRuleCode(verseId, target, allowedRuleCodes);

  if (
    target.expected_min_harakat !== null &&
    target.expected_max_harakat !== null &&
    target.expected_min_harakat > target.expected_max_harakat
  ) {
    throw new Error(`${ctx}: expected_min_harakat > expected_max_harakat`);
  }

  const start = target.text_anchor_start;
  const end = target.text_anchor_end;
  if (start < 0 || end <= start || end > normText.length) {
    throw new Error(
      `${ctx}: anchor [${start}:${end}) out of range for length ${normText.length}`,
    );
  }

  assertBmp(target.target_surface_text);
  const normSurface = normalizeArabicText(target.target_surface_text);
  const actualSlice = normText.slice(start, end);
  if (actualSlice !== normSurface) {
    throw new Error(
      `${ctx}: slice [${start}:${end}]='${actualSlice}' != normalized target_surface_text='${normSurface}'`,
    );
  }

  if (target.word_index < 0 || target.word_index >= words.length) {
    throw new Error(
      `${ctx}: word_index ${target.word_index} out of range [0, ${words.length})`,
    );
  }

  const normWord = normalizeArabicText(words[target.word_index]);
  if (!normWord.includes(normSurface)) {
    throw new Error(
      `${ctx}: words[${target.word_index}] does not contain target_surface_text`,
    );
  }

  const [wordStart, wordEnd] = wordRanges[target.word_index];
  if (start < wordStart || end > wordEnd) {
    throw new Error(
      `${ctx}: anchor [${start}:${end}) falls outside words[${target.word_index}] span [${wordStart}:${wordEnd})`,
    );
  }

  if (
    target.role === 'assess' &&
    target.type === 'mad' &&
    !containsMadCapableLetter(actualSlice)
  ) {
    throw new Error(
      `${ctx}: mad assess span '${actualSlice}' lacks a mad-capable letter`,
    );
  }

  if (target.role === 'reference') {
    validateReferenceConstraints(
      verseId,
      target,
      normText,
      normWord,
      words.length - 1,
    );
  }

  return target.target_key;
}

function assertNoReferenceAssessOverlap(
  verseId: string,
  refSpans: readonly SpanRecord[],
  assessSpans: readonly SpanRecord[],
): void {
  for (const ref of refSpans) {
    for (const assess of assessSpans) {
      if (ref.start < assess.end && assess.start < ref.end) {
        throw new Error(
          `${verseId}: reference target '${ref.key}' [${ref.start}:${ref.end}) overlaps assess target '${assess.key}' [${assess.start}:${assess.end})`,
        );
      }
    }
  }
}

function validateVerse(
  verse: PilotVerse,
  allowedRuleCodes: ReadonlySet<string>,
): void {
  const verseId = verse.verse_id;

  assertBmp(verse.arabic_text);
  assertBmp(verse.arabic_text_normalized);
  const recomputedNorm = normalizeArabicText(verse.arabic_text);
  if (recomputedNorm !== verse.arabic_text_normalized) {
    throw new Error(
      `${verseId}: arabic_text_normalized does not match ${NORMALIZATION_VERSION} output`,
    );
  }

  const actualSha = normalizedSha256(verse.arabic_text_normalized);
  if (verse.normalized_sha256 !== actualSha) {
    throw new Error(
      `${verseId}: normalized_sha256 mismatch (expected ${verse.normalized_sha256}, got ${actualSha})`,
    );
  }

  const wordRanges = computeWordRanges(
    verseId,
    verse.arabic_text_normalized,
    verse.words,
  );
  const seenTargetKeys = new Set<string>();
  const assessSpans: SpanRecord[] = [];
  const refSpans: SpanRecord[] = [];

  for (const target of verse.targets) {
    if (seenTargetKeys.has(target.target_key)) {
      throw new Error(
        `${verseId}: duplicate target_key '${target.target_key}'`,
      );
    }
    seenTargetKeys.add(target.target_key);

    validateSingleTarget({
      verseId,
      target,
      normText: verse.arabic_text_normalized,
      words: verse.words,
      wordRanges,
      allowedRuleCodes,
    });

    const span: SpanRecord = {
      key: target.target_key,
      start: target.text_anchor_start,
      end: target.text_anchor_end,
    };
    const bucket = target.role === 'assess' ? assessSpans : refSpans;
    bucket.push(span);
  }

  if (refSpans.length < MIN_REFERENCE_TARGETS_PER_VERSE) {
    throw new Error(
      `${verseId}: requires >= ${MIN_REFERENCE_TARGETS_PER_VERSE} role='reference' targets, found ${refSpans.length}`,
    );
  }

  assertNoReferenceAssessOverlap(verseId, refSpans, assessSpans);
}

export function loadRuleCodesFromFile(
  ruleCodesPath: string,
): ReadonlySet<string> {
  const parsed = safeParse(
    object({ codes: pipe(array(NonEmptyStringSchema), minLength(1)) }),
    JSON.parse(readFileSync(ruleCodesPath, 'utf8')),
  );
  if (!parsed.success) {
    throw new Error(`Invalid rule_codes payload in ${ruleCodesPath}`);
  }
  for (const code of parsed.output.codes) {
    if (code.includes(':')) {
      throw new Error(`rule_codes entry must not contain colons: ${code}`);
    }
  }
  return new Set(parsed.output.codes);
}

/** Strictly validates a parsed `pilot_targets.json` payload against cross-repo invariants. */
export function validatePilotTargetsPayload(
  payload: unknown,
  allowedRuleCodes: ReadonlySet<string> = DEFAULT_RULE_CODE_SET,
): PilotTargetsFile {
  const parsed = safeParse(PilotTargetsFileSchema, payload);
  if (!parsed.success) {
    const firstIssue = parsed.issues[0];
    throw new Error(
      `Invalid pilot_targets payload: ${firstIssue?.message ?? 'schema mismatch'}`,
    );
  }

  const seenVerseIds = new Set<string>();
  for (const verse of parsed.output.verses) {
    if (seenVerseIds.has(verse.verse_id)) {
      throw new Error(`Duplicate verse_id: ${verse.verse_id}`);
    }
    seenVerseIds.add(verse.verse_id);
    validateVerse(verse, allowedRuleCodes);
  }

  return parsed.output;
}

function fileSha256(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function readExpectedSha256(sha256Path: string): string {
  const raw = readFileSync(sha256Path, 'utf8').trim();
  const firstToken = raw.split(/\s+/)[0] ?? '';
  if (!firstToken) {
    throw new Error(`Empty SHA-256 pin file: ${sha256Path}`);
  }
  return firstToken.toLowerCase();
}

export function loadAndValidatePilotTargets(
  options: Readonly<{
    targetsPath: string;
    sha256Path: string;
    ruleCodesPath?: string;
  }>,
): PilotTargetsFile {
  const actualHash = fileSha256(options.targetsPath);
  const expectedHash = readExpectedSha256(options.sha256Path);
  if (actualHash !== expectedHash) {
    throw new Error(
      `SHA-256 pin mismatch for ${path.basename(options.targetsPath)}: expected ${expectedHash}, got ${actualHash}`,
    );
  }

  const allowedRuleCodes = options.ruleCodesPath
    ? loadRuleCodesFromFile(options.ruleCodesPath)
    : DEFAULT_RULE_CODE_SET;

  const rawJson: unknown = JSON.parse(
    readFileSync(options.targetsPath, 'utf8'),
  );
  return validatePilotTargetsPayload(rawJson, allowedRuleCodes);
}

/**
 * Transactionally upserts verified verses & targets into `pilot_verses` and
 * `pilot_verse_targets`, failing fast if any targeted verse is already frozen.
 */
export async function seedPilotTargets<TSchema extends Record<string, unknown>>(
  database: PostgresJsDatabase<TSchema>,
  payload: PilotTargetsFile,
): Promise<Readonly<{ verses: number; targets: number }>> {
  if (payload.verses.length === 0) {
    return { verses: 0, targets: 0 };
  }

  let targetCount = 0;

  await database.transaction(async (tx) => {
    const verseKeys = payload.verses.map((verse) => verse.verse_id);
    const existingRows = await tx
      .select({
        id: pilotVerses.id,
        verseKey: pilotVerses.verseKey,
        frozenAt: pilotVerses.frozenAt,
      })
      .from(pilotVerses)
      .where(inArray(pilotVerses.verseKey, verseKeys));

    const frozenVerse = existingRows.find((row) => row.frozenAt !== null);
    if (frozenVerse?.frozenAt) {
      throw new Error(
        `Cannot re-seed frozen pilot_verse '${frozenVerse.verseKey}' (frozen_at=${frozenVerse.frozenAt.toISOString()})`,
      );
    }

    const upsertedVerses = await tx
      .insert(pilotVerses)
      .values(
        payload.verses.map((verse) => ({
          verseKey: verse.verse_id,
          surahName: verse.surah_name,
          ayahRange: verse.ayah_range,
          sourceAttribution: verse.source_attribution,
          arabicText: verse.arabic_text,
          arabicTextNormalized: verse.arabic_text_normalized,
          normalizationVersion: verse.normalization_version,
          normalizedSha256: verse.normalized_sha256,
          wordsJson: verse.words,
        })),
      )
      .onConflictDoUpdate({
        target: pilotVerses.verseKey,
        set: {
          surahName: sql`excluded.surah_name`,
          ayahRange: sql`excluded.ayah_range`,
          sourceAttribution: sql`excluded.source_attribution`,
          arabicText: sql`excluded.arabic_text`,
          arabicTextNormalized: sql`excluded.arabic_text_normalized`,
          normalizationVersion: sql`excluded.normalization_version`,
          normalizedSha256: sql`excluded.normalized_sha256`,
          wordsJson: sql`excluded.words_json`,
        },
      })
      .returning({ id: pilotVerses.id, verseKey: pilotVerses.verseKey });

    const verseIdByKey = new Map(
      upsertedVerses.map((row) => [row.verseKey, row.id]),
    );

    const targetValues = payload.verses.flatMap((verse) => {
      const pilotVerseId = verseIdByKey.get(verse.verse_id);
      if (!pilotVerseId) {
        throw new Error(
          `Missing upserted pilot_verse id for '${verse.verse_id}'`,
        );
      }
      return verse.targets.map((target) => ({
        pilotVerseId,
        targetKey: target.target_key,
        type: target.type,
        role: target.role,
        ruleCode:
          target.rule_code === null ? null : (target.rule_code as RuleCode),
        label: target.label,
        expectedMinHarakat: target.expected_min_harakat,
        expectedMaxHarakat: target.expected_max_harakat,
        wordIndex: target.word_index,
        targetSurfaceText: target.target_surface_text,
        textAnchorStart: target.text_anchor_start,
        textAnchorEnd: target.text_anchor_end,
        orderIndex: target.order_index,
      }));
    });

    targetCount = targetValues.length;
    if (targetValues.length > 0) {
      await tx
        .insert(pilotVerseTargets)
        .values(targetValues)
        .onConflictDoUpdate({
          target: [pilotVerseTargets.pilotVerseId, pilotVerseTargets.targetKey],
          set: {
            type: sql`excluded.type`,
            role: sql`excluded.role`,
            ruleCode: sql`excluded.rule_code`,
            label: sql`excluded.label`,
            expectedMinHarakat: sql`excluded.expected_min_harakat`,
            expectedMaxHarakat: sql`excluded.expected_max_harakat`,
            wordIndex: sql`excluded.word_index`,
            targetSurfaceText: sql`excluded.target_surface_text`,
            textAnchorStart: sql`excluded.text_anchor_start`,
            textAnchorEnd: sql`excluded.text_anchor_end`,
            orderIndex: sql`excluded.order_index`,
          },
        });
    }
  });

  return { verses: payload.verses.length, targets: targetCount };
}
