import type { Racer } from './LanProtocol';

export const PHOTO_LIMIT_MS = 250;

export function photoFinish(order: Racer[]) {
  const first = order.find(r => r.place === 1);
  const second = order.find(r => r.place === 2);
  if (first?.timeMs === undefined || second?.timeMs === undefined) return;
  const gap = Math.round(second.timeMs - first.timeMs);
  if (gap < 0 || gap > PHOTO_LIMIT_MS) return;
  return { first, second, gap };
}
export type PhotoFinish = NonNullable<ReturnType<typeof photoFinish>>;

// Run at 1/8 speed, hold on the winner crossing, then show the second crossing.
export function photoTime(elapsedMs: number, gap: number) {
  if (elapsedMs < 1600) return (elapsedMs - 1600) / 8;
  if (elapsedMs < 2600) return 0;
  if (elapsedMs <= 3600 + gap * 8) return Math.min(gap, (elapsedMs - 2600) / 8);
}

/** Record only the selected replay. No camera, microphone or upload. */
export class ClipRecorder {
  private recorder?: MediaRecorder;
  private surface = document.createElement('canvas');
  private chunks: Blob[] = [];
  readonly mime = typeof MediaRecorder !== 'undefined' && typeof this.surface.captureStream === 'function' &&
    ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));

  start(source: HTMLCanvasElement, done: (file?: File) => void) {
    if (!this.mime) return;
    const scale = Math.min(1, 1280 / Math.max(source.width, source.height));
    this.surface.width = Math.max(2, Math.round(source.width * scale / 2) * 2);
    this.surface.height = Math.max(2, Math.round(source.height * scale / 2) * 2);
    let stream: MediaStream | undefined;
    try {
      stream = this.surface.captureStream(30);
      const recorder = this.recorder = new MediaRecorder(stream, { mimeType: this.mime, videoBitsPerSecond: 4500000 });
      this.chunks = [];
      recorder.ondataavailable = e => { if (this.recorder === recorder && e.data.size) this.chunks.push(e.data); };
      recorder.onerror = () => { if (this.recorder === recorder) { this.cancel(); done(); } };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach(t => t.stop());
        if (this.recorder !== recorder) return;
        this.recorder = undefined;
        const type = recorder.mimeType.split(';')[0];
        const name = 'traffic-rush-' + Date.now() + (type === 'video/mp4' ? '.mp4' : '.webm');
        done(this.chunks.length ? new File(this.chunks, name, {type}) : undefined);
        this.chunks = [];
      };
      recorder.start();
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      this.recorder = undefined;
      done();
    }
  }

  frame(source: HTMLCanvasElement) {
    if (this.recorder?.state !== 'recording') return;
    const { width, height } = this.surface;
    const ctx = this.surface.getContext('2d')!;
    const scale = Math.min(width / source.width, height / source.height);
    const w = source.width * scale, h = source.height * scale;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, (width-w)/2, (height-h)/2, w, h);
  }

  finish() {
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  cancel() {
    this.finish();
    this.recorder = undefined;
    this.chunks = [];
  }
}

export function downloadClip(file: File) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
