import { encodeWav, RATE } from '@genesis/sound';
import type { Session } from '../../ui/session.ts';
import { asFile } from './projects.ts';
import type { Score } from './score.ts';

export const webm = (): boolean => typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream && MediaRecorder.isTypeSupported('video/webm');

export function download(title: string, extension: string, file: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = (title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 100) || 'Scene') + '.' + extension;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export function project(s: Session): void {
  download(s.document.title, 'genesis', new Blob([asFile(s.document)], { type: 'application/octet-stream' }));
}
export function frameSize(ratio: number, longest: number): { width: number; height: number } {
  const side = (n: number) => Math.round(n / 2) * 2;
  return { width: side(longest * Math.min(1, ratio)), height: side(longest / Math.max(1, ratio)) };
}

type Progress = (fraction: number) => void;

export async function picture(s: Session, longSide: number, samples: number, signal: AbortSignal, progress: Progress): Promise<Blob> {
  const frame = longSide ? await s.engine.render({
    ...frameSize(s.ratio, longSide), samples, time: s.snapped, shot: s.activeShot.id,
    cancelled: () => signal.aborted, onProgress: (done, total) => progress(done / total),
  }, s.document) : await s.snapshot();
  if (!frame) throw new Error('Wait for a picture to appear, then try again.');
  const canvas = document.createElement('canvas');
  canvas.width = frame.width; canvas.height = frame.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(frame.pixels), frame.width, frame.height), 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode the picture.')), 'image/png'));
}

export async function wav(score: Score): Promise<Blob> {
  const pcm = await score.prepare();
  return new Blob([encodeWav(pcm)], { type: 'audio/wav' });
}

/** A real-time screening, deliberately distinct from the desktop frame-by-frame export. Only the picture and generated score enter the stream. */
export async function clip(s: Session, score: Score, audio: boolean, seconds: number, signal: AbortSignal, progress: Progress): Promise<Blob> {
  const canvas = document.querySelector<HTMLCanvasElement>('.stage > canvas');
  if (!canvas || s.waiting || !webm()) throw new Error('Wait for the picture, or use a browser that records WebM.');
  const from = s.snapped, original = s.document, clock = s.clock;
  const stream = canvas.captureStream(Math.min(original.fps, 60));
  let context: AudioContext | undefined, source: AudioBufferSourceNode | undefined;
  try {
    if (audio) {
      context = new AudioContext({ sampleRate: RATE });
      await context.resume();
      const pcm = await score.prepare();
      const buffer = context.createBuffer(2, pcm.left.length, RATE);
      buffer.copyToChannel(pcm.left, 0); buffer.copyToChannel(pcm.right, 1);
      const destination = context.createMediaStreamDestination();
      source = context.createBufferSource();
      source.buffer = buffer; source.loop = true; source.connect(destination);
      for (const track of destination.stream.getTracks()) stream.addTrack(track);
    }
    signal.throwIfAborted();
    if (s.document !== original || document.hidden) throw new Error('Keep the scene open and the tab visible to record a preview.');
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 6_000_000 });
    const chunks: Blob[] = [];
    return await new Promise<Blob>((resolve, reject) => {
      let timer = 0;
      const stop = (): void => {
        clearInterval(timer);
        if (rec.state !== 'inactive') rec.stop();
      };
      const interrupt = (): void => { stop(); reject(new Error('The preview stopped. Keep this tab visible while recording.')); };
      const cleanup = (): void => {
        clearInterval(timer);
        signal.removeEventListener('abort', interrupt);
        document.removeEventListener('visibilitychange', interrupt);
      };
      rec.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      rec.onerror = () => { cleanup(); reject(new Error('The browser could not record this scene.')); };
      rec.onstop = () => {
        cleanup();
        if (!chunks.length) reject(new Error('The browser returned no pictures.'));
        else resolve(new Blob(chunks, { type: 'video/webm' }));
      };
      const began = performance.now(), elapsed = (): number => (performance.now() - began) / 1000;
      s.clock = () => from + elapsed();
      s.set({ playing: true });
      rec.start();
      source?.start(0, from);
      signal.addEventListener('abort', interrupt, { once: true });
      document.addEventListener('visibilitychange', interrupt);
      timer = window.setInterval(() => {
        if (signal.aborted || s.document !== original || !s.playing) { interrupt(); return; }
        progress(Math.min(1, elapsed() / seconds));
        if (elapsed() >= seconds) stop();
      }, 40);
    });
  } finally {
    s.clock = clock;
    s.set({ playing: false });
    if (s.document === original) s.seek(from);
    for (const track of stream.getTracks()) track.stop();
    await context?.close();
  }
}
