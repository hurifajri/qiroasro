import { createHash } from 'node:crypto';

import { getBmpCanonicalCombiningClass } from './unicode-bmp-ccc';

export const NORMALIZATION_VERSION = 'nfc-ccc-codepoint-v1';

export const MAD_CAPABLE_CHARS: ReadonlySet<string> = new Set([
  '\u0627', // alif
  '\u0648', // waw
  '\u064a', // ya
  '\u0649', // alif maqsura
  '\u0670', // dagger alif (superscript alef)
  '\u0622', // alif with madda above
  '\u06e5', // small waw
  '\u06e6', // small ya
]);

export const WAQF_SIGN_CHARS: ReadonlySet<string> = new Set([
  '\u06d6',
  '\u06d7',
  '\u06d8',
  '\u06d9',
  '\u06da',
  '\u06db',
  '\u06dc',
  '\u06de',
]);

/**
 * Asserts every code unit lies strictly within the Basic Multilingual Plane (U+0000..U+FFFF)
 * so TypeScript UTF-16 indices match Python code-point indices 1:1.
 */
export function assertBmp(text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    const codeUnit = text.charCodeAt(i);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdfff) {
      throw new RangeError(
        `Non-BMP or surrogate code unit U+${codeUnit.toString(16).toUpperCase()} at index ${i}; breaks Python code-point vs TypeScript UTF-16 index parity.`,
      );
    }
  }
}

function sortEqualCccRun(codes: readonly number[]): string {
  const out: number[] = [];
  let cursor = 0;

  while (cursor < codes.length) {
    const currentCcc = getBmpCanonicalCombiningClass(codes[cursor]);
    let end = cursor + 1;
    while (
      end < codes.length &&
      getBmpCanonicalCombiningClass(codes[end]) === currentCcc
    ) {
      end += 1;
    }
    const slice = codes.slice(cursor, end).sort((a, b) => a - b);
    out.push(...slice);
    cursor = end;
  }

  return String.fromCharCode(...out);
}

/**
 * Applies `nfc-ccc-codepoint-v1`: BMP assert, Unicode NFC, then ascending
 * code-point sorting within each equal-CCC combining-mark sub-run.
 */
export function normalizeArabicText(text: string): string {
  assertBmp(text);
  const nfc = text.normalize('NFC');
  assertBmp(nfc);

  let result = '';
  let i = 0;

  while (i < nfc.length) {
    const codeUnit = nfc.charCodeAt(i);
    if (getBmpCanonicalCombiningClass(codeUnit) === 0) {
      result += nfc[i];
      i += 1;
      continue;
    }

    const runCodes: number[] = [];
    while (
      i < nfc.length &&
      getBmpCanonicalCombiningClass(nfc.charCodeAt(i)) > 0
    ) {
      runCodes.push(nfc.charCodeAt(i));
      i += 1;
    }
    result += sortEqualCccRun(runCodes);
  }

  return result;
}

export function normalizedSha256(text: string): string {
  const normalized = normalizeArabicText(text);
  return createHash('sha256')
    .update(Buffer.from(normalized, 'utf8'))
    .digest('hex');
}

export function containsMadCapableLetter(span: string): boolean {
  for (const ch of span) {
    if (MAD_CAPABLE_CHARS.has(ch)) return true;
  }
  return false;
}

export function containsWaqfSign(text: string): boolean {
  for (const ch of text) {
    if (WAQF_SIGN_CHARS.has(ch)) return true;
  }
  return false;
}
