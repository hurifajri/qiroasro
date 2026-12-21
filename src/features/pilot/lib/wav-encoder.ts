export const DEFAULT_WAV_SAMPLE_RATE = 16_000;

/** Downsamples mono Float32 PCM samples using area averaging when sourceRate > targetRate. */
export function downsampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number,
): Float32Array {
  if (targetRate <= 0 || sourceRate <= 0) {
    throw new RangeError('Sample rates must be positive numbers.');
  }
  if (sourceRate === targetRate || input.length === 0) {
    return input;
  }
  if (targetRate > sourceRate) {
    return input;
  }

  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outputLength) {
    const nextOffsetBuffer = Math.min(
      input.length,
      Math.round((offsetResult + 1) * ratio),
    );
    let sum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      sum += input[i] ?? 0;
      count += 1;
    }
    output[offsetResult] = count > 0 ? sum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }

  return output;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes mono Float32 PCM audio into a clean 16 kHz 16-bit PCM RIFF/WAVE
 * byte array with a minimal 44-byte header (zero metadata chunks).
 */
export function encodePcm16MonoWav(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number = DEFAULT_WAV_SAMPLE_RATE,
): Uint8Array {
  const resampled = downsampleFloat32(
    samples,
    sourceSampleRate,
    targetSampleRate,
  );
  const actualRate =
    targetSampleRate > sourceSampleRate ? sourceSampleRate : targetSampleRate;
  const dataByteLength = resampled.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // NumChannels = mono
  view.setUint32(24, actualRate, true);
  view.setUint32(28, actualRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (const rawSample of resampled) {
    const clamped = Math.max(-1, Math.min(1, rawSample));
    const pcm = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(pcm), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}
