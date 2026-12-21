import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from '../arabic-normalize';
import {
  loadAndValidatePilotTargets,
  type PilotTarget,
  type PilotTargetsFile,
  validatePilotTargetsPayload,
} from '../pilot-targets';

/** Strictly synthetic non-Quranic tokens used solely for anchor/validation unit tests. */
function makeSyntheticFixture(): PilotTargetsFile {
  const words = [
    '\u0628\u0627\u062a',
    '\u062a\u0627\u0628',
    '\u062c\u0627\u0645',
    '\u062f\u0627\u0631',
    '\u0633\u0627\u0644',
    '\u0641\u0627\u0646',
    '\u0643\u0627\u0644',
    '\u0645\u0627\u0631',
  ];
  const rawText = words.join(' ');
  const normText = normalizeArabicText(rawText);

  const spanOf = (
    wordIndex: number,
  ): { start: number; end: number; text: string } => {
    const start = words
      .slice(0, wordIndex)
      .reduce((acc, word) => acc + word.length + 1, 0);
    const text = words[wordIndex];
    return { start, end: start + text.length, text };
  };

  const targets: PilotTarget[] = [
    ...Array.from({ length: 5 }, (_, idx): PilotTarget => {
      const span = spanOf(idx);
      return {
        target_key: `ref_${idx + 1}`,
        type: 'mad',
        role: 'reference',
        rule_code: null,
        label: `Synthetic ref ${idx + 1}`,
        expected_min_harakat: 2,
        expected_max_harakat: 2,
        word_index: idx,
        target_surface_text: span.text,
        text_anchor_start: span.start,
        text_anchor_end: span.end,
        order_index: idx,
      };
    }),
    ((): PilotTarget => {
      const span = spanOf(5);
      return {
        target_key: 'assess_mad_1',
        type: 'mad',
        role: 'assess',
        rule_code: 'mad_wajib_muttasil',
        label: 'Synthetic mad assess',
        expected_min_harakat: 4,
        expected_max_harakat: 5,
        word_index: 5,
        target_surface_text: span.text,
        text_anchor_start: span.start,
        text_anchor_end: span.end,
        order_index: 10,
      };
    })(),
  ];

  return {
    version: '1',
    normalization_version: NORMALIZATION_VERSION,
    verses: [
      {
        verse_id: 'synthetic_fixture_001',
        surah_name: 'Synthetic Test Fixture',
        ayah_range: '0-0',
        source_attribution: 'Unit test synthetic tokens (non-Quranic)',
        arabic_text: rawText,
        arabic_text_normalized: normText,
        normalization_version: NORMALIZATION_VERSION,
        normalized_sha256: normalizedSha256(normText),
        words,
        targets,
      },
    ],
  };
}

void test('pilot-targets validator invariants (synthetic non-Quranic fixture)', async (t) => {
  await t.test(
    'accepts valid synthetic fixture with 5+ reference targets',
    () => {
      const fixture = makeSyntheticFixture();
      const validated = validatePilotTargetsPayload(fixture);
      assert.equal(validated.verses.length, 1);
      assert.equal(validated.verses[0]?.targets.length, 6);
    },
  );

  await t.test('verifies SHA-256 pin via loadAndValidatePilotTargets()', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'qiroasro-pilot-'));
    try {
      const targetsPath = path.join(tempDir, 'pilot_targets.json');
      const sha256Path = path.join(tempDir, 'pilot_targets.sha256');
      const encoded = `${JSON.stringify(makeSyntheticFixture(), null, 2)}\n`;
      const digest = createHash('sha256')
        .update(Buffer.from(encoded, 'utf8'))
        .digest('hex');

      writeFileSync(targetsPath, encoded, 'utf8');
      writeFileSync(sha256Path, `${digest}  pilot_targets.json\n`, 'utf8');

      const loaded = loadAndValidatePilotTargets({ targetsPath, sha256Path });
      assert.equal(loaded.verses[0]?.verse_id, 'synthetic_fixture_001');

      writeFileSync(
        sha256Path,
        `${'f'.repeat(64)}  pilot_targets.json\n`,
        'utf8',
      );
      assert.throws(
        () => loadAndValidatePilotTargets({ targetsPath, sha256Path }),
        /SHA-256 pin mismatch/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  await t.test('rejects fewer than 5 reference targets', () => {
    const fixture = makeSyntheticFixture();
    const verse = fixture.verses[0];
    const invalid = {
      ...fixture,
      verses: [{ ...verse, targets: verse.targets.slice(1) }],
    };
    assert.throws(() => validatePilotTargetsPayload(invalid), /reference/);
  });

  await t.test('rejects overlap between reference and assess spans', () => {
    const fixture = makeSyntheticFixture();
    const verse = fixture.verses[0];
    const ref0 = verse.targets[0];
    const overlappingAssess: PilotTarget = {
      ...verse.targets[5],
      target_key: 'assess_overlap',
      word_index: ref0.word_index,
      target_surface_text: ref0.target_surface_text,
      text_anchor_start: ref0.text_anchor_start,
      text_anchor_end: ref0.text_anchor_end,
    };
    const invalid = {
      ...fixture,
      verses: [
        {
          ...verse,
          targets: [...verse.targets.slice(0, 5), overlappingAssess],
        },
      ],
    };
    assert.throws(() => validatePilotTargetsPayload(invalid), /overlaps/);
  });

  await t.test(
    'rejects near_waqaf, final-word, and waqf-sign reference targets',
    () => {
      const fixtureNear = makeSyntheticFixture();
      fixtureNear.verses[0].targets[0] = {
        ...fixtureNear.verses[0].targets[0],
        near_waqaf: true,
      };
      assert.throws(
        () => validatePilotTargetsPayload(fixtureNear),
        /near_waqaf/,
      );

      const fixtureFinal = makeSyntheticFixture();
      const lastIdx = fixtureFinal.verses[0].words.length - 1;
      const lastStart =
        fixtureFinal.verses[0].arabic_text_normalized.lastIndexOf(
          fixtureFinal.verses[0].words[lastIdx],
        );
      fixtureFinal.verses[0].targets[0] = {
        ...fixtureFinal.verses[0].targets[0],
        word_index: lastIdx,
        target_surface_text: fixtureFinal.verses[0].words[lastIdx],
        text_anchor_start: lastStart,
        text_anchor_end:
          lastStart + fixtureFinal.verses[0].words[lastIdx].length,
      };
      assert.throws(
        () => validatePilotTargetsPayload(fixtureFinal),
        /final \(waqaf\) word/,
      );

      const waqfWords = [
        '\u0628\u0627\u062a\u06d6',
        '\u062a\u0627\u0628',
        '\u062c\u0627\u0645',
        '\u062f\u0627\u0631',
        '\u0633\u0627\u0644',
        '\u0641\u0627\u0646',
      ];
      const fixtureWaqf = makeSyntheticFixture();
      const waqfText = waqfWords.join(' ');
      fixtureWaqf.verses[0] = {
        ...fixtureWaqf.verses[0],
        words: waqfWords,
        arabic_text: waqfText,
        arabic_text_normalized: normalizeArabicText(waqfText),
        normalized_sha256: normalizedSha256(waqfText),
        targets: fixtureWaqf.verses[0].targets.map((tgt, idx) => {
          if (idx !== 0) return tgt;
          return {
            ...tgt,
            target_surface_text: waqfWords[0],
            text_anchor_start: 0,
            text_anchor_end: waqfWords[0].length,
          };
        }),
      };
      assert.throws(
        () => validatePilotTargetsPayload(fixtureWaqf),
        /waqf sign/,
      );
    },
  );

  await t.test(
    'rejects invalid rule_code and mad assess without mad-capable letter',
    () => {
      const fixtureBadCode = makeSyntheticFixture();
      fixtureBadCode.verses[0].targets[5] = {
        ...fixtureBadCode.verses[0].targets[5],
        rule_code: 'mad:invalid',
      };
      assert.throws(
        () => validatePilotTargetsPayload(fixtureBadCode),
        /not in closed enum/,
      );

      const noMadWords = [
        '\u0628\u0627\u062a',
        '\u062a\u0627\u0628',
        '\u062c\u0627\u0645',
        '\u062f\u0627\u0631',
        '\u0633\u0627\u0644',
        '\u0628\u062a',
        '\u0643\u0627\u0644',
      ];
      const noMadText = noMadWords.join(' ');
      const fixtureNoMad = makeSyntheticFixture();
      const start5 = noMadText.indexOf(noMadWords[5]);
      fixtureNoMad.verses[0] = {
        ...fixtureNoMad.verses[0],
        words: noMadWords,
        arabic_text: noMadText,
        arabic_text_normalized: normalizeArabicText(noMadText),
        normalized_sha256: normalizedSha256(noMadText),
        targets: fixtureNoMad.verses[0].targets.map((tgt, idx) => {
          if (idx !== 5) return tgt;
          return {
            ...tgt,
            target_surface_text: noMadWords[5],
            text_anchor_start: start5,
            text_anchor_end: start5 + noMadWords[5].length,
          };
        }),
      };
      assert.throws(
        () => validatePilotTargetsPayload(fixtureNoMad),
        /lacks a mad-capable letter/,
      );
    },
  );

  await t.test('rejects anchor mismatch and out-of-range word_index', () => {
    const fixtureBadAnchor = makeSyntheticFixture();
    fixtureBadAnchor.verses[0].targets[0] = {
      ...fixtureBadAnchor.verses[0].targets[0],
      text_anchor_end:
        fixtureBadAnchor.verses[0].targets[0].text_anchor_end - 1,
    };
    assert.throws(() => validatePilotTargetsPayload(fixtureBadAnchor), /slice/);

    const fixtureBadWord = makeSyntheticFixture();
    fixtureBadWord.verses[0].targets[0] = {
      ...fixtureBadWord.verses[0].targets[0],
      word_index: 99,
    };
    assert.throws(
      () => validatePilotTargetsPayload(fixtureBadWord),
      /word_index/,
    );
  });
});
