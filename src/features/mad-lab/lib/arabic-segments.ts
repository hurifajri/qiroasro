export type AnchorSpan = Readonly<{
  targetKey: string;
  textAnchorStart: number;
  textAnchorEnd: number;
}>;

export type VerseTextSegment =
  | Readonly<{
      kind: 'plain';
      text: string;
      start: number;
      end: number;
    }>
  | Readonly<{
      kind: 'target';
      text: string;
      start: number;
      end: number;
      targetKey: string;
    }>;

/**
 * Splits normalized Arabic verse text into ordered plain and target spans
 * using BMP code-point offsets (`[textAnchorStart, textAnchorEnd)`).
 */
export function buildVerseTextSegments(
  arabicTextNormalized: string,
  targets: readonly AnchorSpan[],
): VerseTextSegment[] {
  const length = arabicTextNormalized.length;
  const sorted = [...targets]
    .filter(
      (t) =>
        t.textAnchorStart >= 0 &&
        t.textAnchorEnd > t.textAnchorStart &&
        t.textAnchorEnd <= length,
    )
    .sort((a, b) => a.textAnchorStart - b.textAnchorStart);

  const segments: VerseTextSegment[] = [];
  let cursor = 0;

  for (const target of sorted) {
    if (target.textAnchorStart < cursor) {
      continue;
    }
    if (target.textAnchorStart > cursor) {
      segments.push({
        kind: 'plain',
        text: arabicTextNormalized.slice(cursor, target.textAnchorStart),
        start: cursor,
        end: target.textAnchorStart,
      });
    }
    segments.push({
      kind: 'target',
      text: arabicTextNormalized.slice(
        target.textAnchorStart,
        target.textAnchorEnd,
      ),
      start: target.textAnchorStart,
      end: target.textAnchorEnd,
      targetKey: target.targetKey,
    });
    cursor = target.textAnchorEnd;
  }

  if (cursor < length) {
    segments.push({
      kind: 'plain',
      text: arabicTextNormalized.slice(cursor, length),
      start: cursor,
      end: length,
    });
  }

  return segments;
}
