import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertBmp,
  containsMadCapableLetter,
  containsWaqfSign,
  NORMALIZATION_VERSION,
  normalizeArabicText,
  normalizedSha256,
} from '../arabic-normalize';

void test('arabic-normalize nfc-ccc-codepoint-v1 invariants', async (t) => {
  await t.test('exports expected normalization version', () => {
    assert.equal(NORMALIZATION_VERSION, 'nfc-ccc-codepoint-v1');
  });

  await t.test('applies NFC to decomposed synthetic text', () => {
    const decomposed = 'e\u0301';
    assert.equal(normalizeArabicText(decomposed), '\u00e9');
  });

  await t.test(
    'sorts contiguous combining marks with identical CCC ascending',
    () => {
      // Both U+0653 (maddah above) and U+0657 (inverted damma) have CCC=230.
      // On base U+0628 (ba), neither composes with the base under NFC.
      const unsorted = '\u0628\u0657\u0653';
      const sorted = '\u0628\u0653\u0657';
      assert.equal(normalizeArabicText(unsorted), sorted);

      // Different CCC values retain canonical CCC order (fatha=30 before shadda=33 before maddah=230).
      const mixedOrder = '\u0628\u0653\u0651\u064e';
      assert.equal(normalizeArabicText(mixedOrder), '\u0628\u064e\u0651\u0653');
    },
  );

  await t.test('rejects non-BMP code points and lone surrogates', () => {
    assert.throws(() => assertBmp('abc\u{1F600}'), RangeError);
    assert.throws(() => normalizeArabicText('abc\u{1F600}'), RangeError);
    assert.throws(() => assertBmp('\ud800'), RangeError);
  });

  await t.test('produces stable SHA-256 over normalized UTF-8 bytes', () => {
    const a = normalizedSha256('\u0628\u0657\u0653');
    const b = normalizedSha256('\u0628\u0653\u0657');
    assert.equal(a, b);
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  await t.test('detects mad-capable letters and waqf signs', () => {
    assert.equal(containsMadCapableLetter('\u0628\u0627'), true);
    assert.equal(containsMadCapableLetter('\u0628\u062a'), false);
    assert.equal(containsWaqfSign('\u0628\u06d6'), true);
    assert.equal(containsWaqfSign('\u0628\u0627'), false);
  });
});
