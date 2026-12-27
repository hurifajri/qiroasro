import {
  DEFAULT_WAV_SAMPLE_RATE,
  encodePcm16MonoWav,
} from '@/features/pilot/lib/wav-encoder';

export type LiveVoiceFrame = Readonly<{
  rmsDb: number;
  zcr: number;
  isVoiced: boolean;
  voiceHoldMs: number;
}>;

export type MadAudioCaptureHandle = Readonly<{
  stop: () => Promise<Readonly<{ blob: Blob; durationMs: number }>>;
  cancel: () => void;
}>;

export type StartMadAudioOptions = Readonly<{
  onVoiceFrame?: (frame: LiveVoiceFrame) => void;
  /** Optional PCM chunk hook for future Option C WebSocket streaming. */
  onPcmChunk?: (samples: Float32Array, sampleRate: number) => void;
  energyDbThreshold?: number;
  maxZcr?: number;
  gapBridgeMs?: number;
}>;

const DEFAULT_ENERGY_DB = -38;
const DEFAULT_MAX_ZCR = 0.35;
const DEFAULT_GAP_BRIDGE_MS = 40;

function computeRmsDbAndZcr(samples: Float32Array): Readonly<{
  rmsDb: number;
  zcr: number;
}> {
  if (samples.length === 0) {
    return { rmsDb: -120, zcr: 0 };
  }
  let sumSq = 0;
  let crossings = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i] ?? 0;
    sumSq += val * val;
    if (i > 0) {
      const prev = samples[i - 1] ?? 0;
      if ((val >= 0 && prev < 0) || (val < 0 && prev >= 0)) {
        crossings += 1;
      }
    }
  }
  const rms = Math.sqrt(sumSq / samples.length + 1e-12);
  const rmsDb = 20 * Math.log10(rms + 1e-12);
  const zcr = samples.length > 1 ? crossings / (samples.length - 1) : 0;
  return { rmsDb, zcr };
}

function mergeChunks(chunks: readonly Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function stopStreamTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * Captures 16 kHz mono WAV via AudioWorklet while emitting real-time RMS/voicing
 * frames (~20 ms cadence) and exposing `onPcmChunk` for future streaming ASR.
 */
export async function startMadAudioCapture(
  options: StartMadAudioOptions = {},
): Promise<MadAudioCaptureHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const audioCtx = new AudioContext();
  if (!audioCtx.audioWorklet) {
    stopStreamTracks(stream);
    void audioCtx.close();
    throw new Error('AudioWorklet is not supported in this browser.');
  }

  const workletSource = `
    class MadPcmProcessor extends AudioWorkletProcessor {
      process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (channel) {
          this.port.postMessage(channel.slice(0));
        }
        return true;
      }
    }
    registerProcessor('mad-pcm-processor', MadPcmProcessor);
  `;
  const workletUrl = URL.createObjectURL(
    new Blob([workletSource], { type: 'application/javascript' }),
  );
  try {
    await audioCtx.audioWorklet.addModule(workletUrl);
  } finally {
    URL.revokeObjectURL(workletUrl);
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(audioCtx, 'mad-pcm-processor');
  const chunks: Float32Array[] = [];
  const startedAt = Date.now();
  const energyThreshold = options.energyDbThreshold ?? DEFAULT_ENERGY_DB;
  const maxZcr = options.maxZcr ?? DEFAULT_MAX_ZCR;
  const gapBridgeMs = options.gapBridgeMs ?? DEFAULT_GAP_BRIDGE_MS;

  let isClosed = false;
  let pendingSamples = 0;
  let pendingBatch: Float32Array[] = [];
  let activeHoldMs = 0;
  let unvoicedGapMs = 0;
  const windowSamples = Math.max(1, Math.round(audioCtx.sampleRate * 0.02));

  node.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (isClosed) return;
    const copy = new Float32Array(event.data);
    chunks.push(copy);
    options.onPcmChunk?.(copy, audioCtx.sampleRate);

    pendingBatch.push(copy);
    pendingSamples += copy.length;
    if (pendingSamples < windowSamples) return;

    const frame = mergeChunks(pendingBatch);
    const frameMs = (frame.length / audioCtx.sampleRate) * 1000;
    pendingBatch = [];
    pendingSamples = 0;

    const { rmsDb, zcr } = computeRmsDbAndZcr(frame);
    const rawVoiced = rmsDb >= energyThreshold && zcr <= maxZcr;
    if (rawVoiced) {
      activeHoldMs += frameMs + unvoicedGapMs;
      unvoicedGapMs = 0;
    } else if (activeHoldMs > 0 && unvoicedGapMs + frameMs <= gapBridgeMs) {
      unvoicedGapMs += frameMs;
    } else {
      activeHoldMs = 0;
      unvoicedGapMs = 0;
    }

    options.onVoiceFrame?.({
      rmsDb,
      zcr,
      isVoiced: activeHoldMs > 0,
      voiceHoldMs: activeHoldMs,
    });
  };

  source.connect(node);
  node.connect(audioCtx.destination);

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    node.disconnect();
    source.disconnect();
    stopStreamTracks(stream);
    void audioCtx.close();
  };

  return {
    stop: async () => {
      const sampleRate = audioCtx.sampleRate;
      const merged = mergeChunks(chunks);
      cleanup();
      await Promise.resolve();
      const wavBytes = encodePcm16MonoWav(
        merged,
        sampleRate,
        DEFAULT_WAV_SAMPLE_RATE,
      );
      const buffer = new ArrayBuffer(wavBytes.byteLength);
      new Uint8Array(buffer).set(wavBytes);
      return {
        blob: new Blob([buffer], { type: 'audio/wav' }),
        durationMs: Math.max(0, Date.now() - startedAt),
      };
    },
    cancel: cleanup,
  };
}
