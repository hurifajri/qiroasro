import { DEFAULT_WAV_SAMPLE_RATE, encodePcm16MonoWav } from './wav-encoder';

export const RECORDING_MIME_PRIORITY = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export type RecordedAudioResult = Readonly<{
  blob: Blob;
  mimeType: string;
  durationMs: number;
  usedWavFallback: boolean;
}>;

export type BrowserAudioRecorder = Readonly<{
  mimeType: string;
  usedWavFallback: boolean;
  stop: () => Promise<RecordedAudioResult>;
  cancel: () => void;
}>;

/** Prefers MP4/AAC for Android Chrome -> iOS Safari playback, else WebM/Ogg, else null (WAV fallback). */
export function selectPreferredRecordingMimeType(
  isTypeSupported: (mime: string) => boolean,
): string | null {
  for (const candidate of RECORDING_MIME_PRIORITY) {
    if (isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return null;
}

function normalizeBaseMime(raw: string): string {
  return (raw.split(';', 1)[0] ?? 'audio/webm').trim().toLowerCase();
}

function mergeChunks(chunks: readonly Float32Array[]): Float32Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function stopMediaStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function startMediaRecorder(
  stream: MediaStream,
  selectedMime: string,
): BrowserAudioRecorder {
  const recorder = new MediaRecorder(stream, { mimeType: selectedMime });
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  let isCancelled = false;

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) {
      chunks.push(event.data);
    }
  });
  recorder.start(250);

  return {
    mimeType: normalizeBaseMime(selectedMime),
    usedWavFallback: false,
    stop: async () =>
      new Promise<RecordedAudioResult>((resolve, reject) => {
        if (isCancelled) {
          reject(new Error('Recording was cancelled.'));
          return;
        }
        recorder.addEventListener(
          'stop',
          () => {
            stopMediaStream(stream);
            const resolvedMime = normalizeBaseMime(
              recorder.mimeType || selectedMime,
            );
            resolve({
              blob: new Blob(chunks, { type: resolvedMime }),
              mimeType: resolvedMime,
              durationMs: Math.max(0, Date.now() - startedAt),
              usedWavFallback: false,
            });
          },
          { once: true },
        );
        recorder.addEventListener(
          'error',
          () => {
            stopMediaStream(stream);
            reject(new Error('Audio recording failed.'));
          },
          { once: true },
        );
        recorder.stop();
      }),
    cancel: () => {
      isCancelled = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      stopMediaStream(stream);
    },
  };
}

async function startWavFallbackRecorder(
  stream: MediaStream,
): Promise<BrowserAudioRecorder> {
  const audioCtx = new AudioContext();
  if (!audioCtx.audioWorklet) {
    stopMediaStream(stream);
    void audioCtx.close();
    throw new Error(
      'AudioWorklet is not available in this browser for WAV recording.',
    );
  }

  const workletSource = `
    class PcmCaptureProcessor extends AudioWorkletProcessor {
      process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (channel) {
          this.port.postMessage(channel.slice(0));
        }
        return true;
      }
    }
    registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
  `;
  const workletBlobUrl = URL.createObjectURL(
    new Blob([workletSource], { type: 'application/javascript' }),
  );
  try {
    await audioCtx.audioWorklet.addModule(workletBlobUrl);
  } finally {
    URL.revokeObjectURL(workletBlobUrl);
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const workletNode = new AudioWorkletNode(audioCtx, 'pcm-capture-processor');
  const chunks: Float32Array[] = [];
  const startedAt = Date.now();
  let isClosed = false;

  workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (isClosed) return;
    chunks.push(new Float32Array(event.data));
  };

  source.connect(workletNode);
  workletNode.connect(audioCtx.destination);

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    workletNode.disconnect();
    source.disconnect();
    stopMediaStream(stream);
    void audioCtx.close();
  };

  return {
    mimeType: 'audio/wav',
    usedWavFallback: true,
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
        mimeType: 'audio/wav',
        durationMs: Math.max(0, Date.now() - startedAt),
        usedWavFallback: true,
      };
    },
    cancel: cleanup,
  };
}

export async function createBrowserAudioRecorder(
  options?: Readonly<{ preferWavFallback?: boolean }>,
): Promise<BrowserAudioRecorder> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      channelCount: 1,
    },
  });

  const canUseMediaRecorder =
    !options?.preferWavFallback && typeof MediaRecorder !== 'undefined';

  if (canUseMediaRecorder) {
    const selectedMime = selectPreferredRecordingMimeType((mime) =>
      MediaRecorder.isTypeSupported(mime),
    );
    if (selectedMime) {
      return startMediaRecorder(stream, selectedMime);
    }
  }

  return startWavFallbackRecorder(stream);
}
