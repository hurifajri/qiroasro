import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildVerseTextSegments } from '@/features/mad-lab/lib/arabic-segments';
import {
  buildGuidedPaceSchedule,
  evaluateGuidedFrame,
} from '@/features/mad-lab/lib/guided-pace-engine';
import {
  filterAnalysisTargetsByFocus,
  formatAiHarakat,
  formatAiRatio,
  formatExpectedHarakat,
  isGhunnahTarget,
  resolveBorderlineHintKey,
  resolveCalibratedHarakat,
  resolveInfoNoteKey,
} from '@/features/mad-lab/lib/mad-target-display';
import {
  buildMushafAyahs,
  buildSingleTargetWordSegments,
  formatAyahMarker,
  pickNextTargetKeyForWord,
  resolveWordDisplayZone,
  toArabicIndicDigits,
} from '@/features/mad-lab/lib/mushaf-layout';
import type { MadLabAssessTarget } from '@/features/mad-lab/types';

void test('buildVerseTextSegments splits RTL Arabic around target anchors', () => {
  const text = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ';
  const start = text.indexOf('مَٰ');
  const end = start + 'مَٰ'.length;
  const segments = buildVerseTextSegments(text, [
    { targetKey: 't1', textAnchorStart: start, textAnchorEnd: end },
  ]);

  assert.equal(segments.length, 3);
  assert.equal(segments[0]?.kind, 'plain');
  assert.equal(segments[1]?.kind, 'target');
  assert.equal(segments[1]?.text, 'مَٰ');
  assert.equal(segments[2]?.kind, 'plain');
  assert.equal(segments.map((s) => s.text).join(''), text);
});

void test('guided pace schedule and live frame transitions yellow -> green -> red', () => {
  const targets: MadLabAssessTarget[] = [
    {
      targetKey: 'm1',
      label: 'ma',
      ruleCode: 'mad_thabii',
      wordIndex: 2,
      targetSurfaceText: 'مَٰ',
      textAnchorStart: 0,
      textAnchorEnd: 2,
      expectedMinHarakat: 2,
      expectedMaxHarakat: 2,
      orderIndex: 0,
    },
  ];
  const schedule = buildGuidedPaceSchedule(targets, 200);
  assert.equal(schedule.cues.length, 1);
  const cue = schedule.cues[0];
  assert.ok(cue);
  assert.equal(cue.endMs - cue.startMs, 400);

  const idle = evaluateGuidedFrame(schedule, cue.startMs + 50, false, 0);
  assert.equal(idle.zone, 'info');
  assert.equal(idle.status, 'idle');

  const shortFrame = evaluateGuidedFrame(
    schedule,
    cue.startMs + 100,
    true,
    150,
  );
  assert.equal(shortFrame.zone, 'yellow');
  assert.equal(shortFrame.status, 'short');

  const okFrame = evaluateGuidedFrame(schedule, cue.startMs + 350, true, 400);
  assert.equal(okFrame.zone, 'green');
  assert.equal(okFrame.status, 'ok');

  const longFrame = evaluateGuidedFrame(schedule, cue.endMs + 100, true, 650);
  assert.equal(longFrame.zone, 'red');
  assert.equal(longFrame.status, 'long');
});

void test('mad target display helpers format harakat and info notes accurately', () => {
  assert.equal(
    formatExpectedHarakat({
      rule_code: 'mad_thabii',
      expected_min_harakat: 2,
      expected_max_harakat: 2,
    }),
    '2',
  );
  assert.equal(
    formatExpectedHarakat({
      rule_code: 'mad_wajib_muttasil',
      expected_min_harakat: 4,
      expected_max_harakat: 5,
    }),
    '4–5',
  );
  assert.equal(
    formatExpectedHarakat({
      rule_code: 'mad_arid_lissukun',
      expected_min_harakat: 2,
      expected_max_harakat: 6,
    }),
    '2 / 4 / 6',
  );
  assert.equal(formatAiHarakat(2.42), '2');
  assert.equal(formatAiHarakat(2.743), '3');
  assert.equal(formatAiHarakat(0.4), '1');
  assert.equal(formatAiHarakat(null), null);
  assert.equal(formatAiRatio(4.6), '4.60');
  assert.equal(formatAiRatio(null), null);
  assert.equal(
    resolveCalibratedHarakat({ estimated_harakat: 2.34, ratio: 9.9 }),
    2.34,
  );
  assert.equal(resolveCalibratedHarakat({ ratio: 1.0 }), 1.0);
  assert.equal(resolveCalibratedHarakat({ ratio: 2.55 }), 2.0);
  assert.equal(resolveCalibratedHarakat({ ratio: 8.75 }), 6.0);
  assert.equal(formatAiHarakat(resolveCalibratedHarakat({ ratio: 3.19 })), '2');
  assert.equal(resolveCalibratedHarakat({ ratio: null }), null);
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_lazim',
      zone: 'green',
      ratio: 6.0,
    }),
    'mad_lazim_borderline',
  );
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_lazim',
      zone: 'green',
      ratio: 4.6,
    }),
    null,
  );
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_lazim',
      zone: 'green',
      ratio: 8.6,
    }),
    null,
  );
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_thabii',
      zone: 'green',
      ratio: 3.1,
    }),
    'mad_thabii_borderline',
  );
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_thabii',
      zone: 'green',
      ratio: 2.2,
    }),
    null,
  );
  assert.equal(
    resolveBorderlineHintKey({
      rule_code: 'mad_wajib_muttasil',
      zone: 'green',
      ratio: 3.5,
    }),
    'mad_4_5_borderline',
  );
  assert.equal(
    resolveInfoNoteKey({ rule_code: 'mad_arid_lissukun', zone: 'info' }),
    'mad_arid_lissukun',
  );
  assert.equal(
    resolveInfoNoteKey({ rule_code: 'mad_layyin', zone: 'info' }),
    'mad_layyin',
  );
  assert.equal(
    resolveInfoNoteKey({ rule_code: 'mad_thabii', zone: 'abstain' }),
    'abstain',
  );
  assert.equal(
    resolveInfoNoteKey({ rule_code: 'mad_thabii', zone: 'green' }),
    null,
  );
});

void test('mushaf layout groups all 4 pilot surahs into ayahs without splitting words', () => {
  assert.equal(toArabicIndicDigits(1), '١');
  assert.equal(toArabicIndicDigits(12), '١٢');
  assert.equal(formatAyahMarker(1, 'kfgqpc_hafs'), '١');
  assert.equal(formatAyahMarker(1, 'amiri_quran'), '﴿١﴾');

  const raw = JSON.parse(
    readFileSync(path.resolve(process.cwd(), 'pilot_targets.json'), 'utf8'),
  ) as {
    verses: {
      verse_id: string;
      arabic_text_normalized: string;
      words: string[];
      targets: {
        target_key: string;
        role: string;
        word_index: number;
        order_index: number;
        target_surface_text: string;
        text_anchor_start: number;
        text_anchor_end: number;
      }[];
    }[];
  };

  const expectedAyahCounts: Record<string, number> = {
    s001_a001_007: 7,
    s097_a001_005: 5,
    s106_a001_004: 4,
    s110_a001_003: 3,
  };

  for (const verse of raw.verses) {
    const assess = verse.targets
      .filter((t) => t.role === 'assess')
      .map((t) => ({
        targetKey: t.target_key,
        wordIndex: t.word_index,
        orderIndex: t.order_index,
        textAnchorStart: t.text_anchor_start,
        textAnchorEnd: t.text_anchor_end,
      }));
    const ayahs = buildMushafAyahs({
      verseKey: verse.verse_id,
      words: verse.words,
      arabicTextNormalized: verse.arabic_text_normalized,
      targets: assess,
    });
    assert.equal(ayahs.length, expectedAyahCounts[verse.verse_id]);
    const flattened = ayahs.flatMap((a) => a.words.map((w) => w.text));
    assert.deepEqual(flattened, verse.words);

    if (verse.verse_id === 's001_a001_007') {
      const lastWord = ayahs[6]?.words[ayahs[6].words.length - 1];
      assert.ok(lastWord);
      assert.equal(lastWord.text, 'ٱلضَّآلِّينَ');
      assert.deepEqual(lastWord.targetKeys, [
        'alfatihah_mad_17',
        'alfatihah_mad_18',
      ]);
      assert.equal(lastWord.segments.map((s) => s.text).join(''), 'ٱلضَّآلِّينَ');
      assert.deepEqual(lastWord.segments, [
        { kind: 'plain', text: 'ٱل' },
        { kind: 'target', text: 'ضَّآ', targetKey: 'alfatihah_mad_17' },
        { kind: 'target', text: 'لِّي', targetKey: 'alfatihah_mad_18' },
        { kind: 'plain', text: 'نَ' },
      ]);
      assert.equal(
        resolveWordDisplayZone(lastWord.targetKeys, {
          alfatihah_mad_17: 'yellow',
          alfatihah_mad_18: 'info',
        }),
        'yellow',
      );
      assert.equal(
        pickNextTargetKeyForWord(lastWord.targetKeys, null, {
          alfatihah_mad_17: 'green',
          alfatihah_mad_18: 'red',
        }),
        'alfatihah_mad_18',
      );
      assert.equal(
        pickNextTargetKeyForWord(lastWord.targetKeys, 'alfatihah_mad_17', {
          alfatihah_mad_17: 'green',
          alfatihah_mad_18: 'info',
        }),
        'alfatihah_mad_18',
      );

      const t17 = verse.targets.find(
        (t) => t.target_key === 'alfatihah_mad_17',
      );
      const t18 = verse.targets.find(
        (t) => t.target_key === 'alfatihah_mad_18',
      );
      assert.ok(t17);
      assert.ok(t18);
      assert.deepEqual(
        buildSingleTargetWordSegments({
          arabicTextNormalized: verse.arabic_text_normalized,
          words: verse.words,
          target: t17,
        }),
        [
          { kind: 'plain', text: 'ٱل' },
          { kind: 'target', text: 'ضَّآ', targetKey: 'alfatihah_mad_17' },
          { kind: 'plain', text: 'لِّينَ' },
        ],
      );
      assert.deepEqual(
        buildSingleTargetWordSegments({
          arabicTextNormalized: verse.arabic_text_normalized,
          words: verse.words,
          target: t18,
        }),
        [
          { kind: 'plain', text: 'ٱلضَّآ' },
          { kind: 'target', text: 'لِّي', targetKey: 'alfatihah_mad_18' },
          { kind: 'plain', text: 'نَ' },
        ],
      );
    }
  }
});

function collectObjectKeys(
  value: Record<string, unknown>,
  prefix = '',
): string[] {
  const keys: string[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      keys.push(
        ...collectObjectKeys(entry as Record<string, unknown>, fullKey),
      );
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort((a, b) => a.localeCompare(b));
}

void test('mad_lab i18n keys match identically across all 5 locales including history delete keys', () => {
  const locales = ['ar', 'en', 'id', 'ms', 'tr'] as const;
  const requiredDeleteKeys = [
    'history.delete_aria',
    'history.delete_dialog_title',
    'history.delete_dialog_description',
    'history.delete_cancel',
    'history.delete_confirm',
    'history.deleting',
    'history.delete_error',
  ];

  const baseline = collectObjectKeys(
    (
      JSON.parse(
        readFileSync(
          path.resolve(process.cwd(), 'src/i18n/locales/en/page.json'),
          'utf8',
        ),
      ) as { mad_lab: Record<string, unknown> }
    ).mad_lab,
  );

  for (const reqKey of requiredDeleteKeys) {
    assert.ok(baseline.includes(reqKey), `Missing en mad_lab key: ${reqKey}`);
  }

  for (const locale of locales) {
    const parsed = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), `src/i18n/locales/${locale}/page.json`),
        'utf8',
      ),
    ) as { mad_lab: Record<string, unknown> };
    const localeKeys = collectObjectKeys(parsed.mad_lab);
    assert.deepEqual(
      localeKeys,
      baseline,
      `mad_lab key mismatch for locale ${locale}`,
    );
  }
});

void test('lab_ghunnah_catalog covers 7 surahs and 8 rules with clean mushaf layout and display helpers', () => {
  const catalog = JSON.parse(
    readFileSync(
      path.resolve(process.cwd(), 'lab_ghunnah_catalog.json'),
      'utf8',
    ),
  ) as {
    extra_verses: {
      verse_id: string;
      arabic_text_normalized: string;
      words: string[];
      targets: {
        target_key: string;
        role: string;
        word_index: number;
        order_index: number;
        text_anchor_start: number;
        text_anchor_end: number;
      }[];
    }[];
    ghunnah_targets_by_verse: Record<
      string,
      {
        target_key: string;
        rule_code: string;
        ghunnah_level: string;
        text_anchor_start: number;
        text_anchor_end: number;
        target_surface_text: string;
      }[]
    >;
  };

  assert.equal(catalog.extra_verses.length, 3);
  assert.equal(Object.keys(catalog.ghunnah_targets_by_verse).length, 7);

  const expectedCounts: Record<string, number> = {
    s104_a001_009: 9,
    s105_a001_005: 5,
    s111_a001_005: 5,
  };
  for (const verse of catalog.extra_verses) {
    const assess = verse.targets
      .filter((t) => t.role === 'assess')
      .map((t) => ({
        targetKey: t.target_key,
        wordIndex: t.word_index,
        orderIndex: t.order_index,
        textAnchorStart: t.text_anchor_start,
        textAnchorEnd: t.text_anchor_end,
      }));
    const ayahs = buildMushafAyahs({
      verseKey: verse.verse_id,
      words: verse.words,
      arabicTextNormalized: verse.arabic_text_normalized,
      targets: assess,
    });
    assert.equal(ayahs.length, expectedCounts[verse.verse_id]);
    assert.deepEqual(
      ayahs.flatMap((a) => a.words.map((w) => w.text)),
      verse.words,
    );
  }

  const allGhunnah = Object.values(catalog.ghunnah_targets_by_verse).flat();
  assert.equal(allGhunnah.length, 42);
  const rules = new Set(allGhunnah.map((item) => item.rule_code));
  assert.deepEqual(
    [...rules].sort((a, b) => a.localeCompare(b)),
    [
      'ghunnah_musyaddadah',
      'idgham_bighunnah',
      'idgham_mimi',
      'idzhar_halqi',
      'idzhar_syafawi',
      'ikhfa_haqiqi',
      'ikhfa_syafawi',
      'iqlab',
    ],
  );

  assert.equal(
    isGhunnahTarget({ category: 'ghunnah', rule_code: 'iqlab' }),
    true,
  );
  assert.equal(
    isGhunnahTarget({ category: 'mad', rule_code: 'mad_thabii' }),
    false,
  );
  assert.equal(
    formatAiHarakat(
      resolveCalibratedHarakat({
        category: 'ghunnah',
        rule_code: 'ghunnah_musyaddadah',
        ratio: 6.4,
      }),
    ),
    '2',
  );
  assert.equal(
    formatAiHarakat(
      resolveCalibratedHarakat({
        category: 'ghunnah',
        rule_code: 'idzhar_halqi',
        ratio: 2.5,
      }),
    ),
    '1',
  );
  assert.equal(
    resolveBorderlineHintKey({
      category: 'ghunnah',
      rule_code: 'idzhar_halqi',
      zone: 'green',
      ratio: 3.1,
    }),
    'ghunnah_idzhar_borderline',
  );
  assert.equal(
    resolveBorderlineHintKey({
      category: 'ghunnah',
      rule_code: 'idgham_mimi',
      zone: 'green',
      ratio: 4.0,
    }),
    'ghunnah_full_borderline',
  );

  const mixed = [
    { target_key: 'm1', category: 'mad' as const, rule_code: 'mad_thabii' },
    { target_key: 'g1', category: 'ghunnah' as const, rule_code: 'iqlab' },
  ];
  assert.equal(filterAnalysisTargetsByFocus(mixed, 'mad').length, 1);
  assert.equal(filterAnalysisTargetsByFocus(mixed, 'ghunnah').length, 1);
  assert.equal(filterAnalysisTargetsByFocus(mixed, 'both').length, 2);
});
