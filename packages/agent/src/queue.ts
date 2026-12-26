import type { Delivery } from './production-commands.ts';

interface Ticket {
  readonly signal: AbortSignal;
  readonly position: (ahead: number) => void;
  readonly grant: () => void;
  readonly withdraw: () => void;
}

/** One production export at a time per host. A queued job has no open films, scratch WAV or GPU state. */
export class DeliveryQueue {
  private readonly tickets: Ticket[] = [];
  private busy = false;

  async run(signal: AbortSignal, position: Ticket['position'], work: () => Promise<void>): Promise<void> {
    signal.throwIfAborted();
    await new Promise<void>((grant, reject) => {
      const withdraw = () => {
        const i = this.tickets.indexOf(ticket);
        if (i < 0) return;
        this.tickets.splice(i, 1);
        reject(signal.reason);
        this.advance();
      };
      const ticket = { signal, position, grant, withdraw };
      this.tickets.push(ticket);
      signal.addEventListener('abort', withdraw, { once: true });
      this.advance();
    });
    try { signal.throwIfAborted(); await work(); }
    finally { this.busy = false; this.advance(); }
  }

  private advance(): void {
    if (!this.busy && this.tickets.length) {
      this.busy = true;
      const next = this.tickets.shift()!;
      next.signal.removeEventListener('abort', next.withdraw);
      next.position(0);
      next.grant();
    }
    this.tickets.forEach((v, i) => v.position(i + 1));
  }
}

/** Storage budget in bytes. Compressed output varies. Keep headroom for the master, a stereo mix and the system. */
export function allowance(
  s: { width: number; height: number; total: number; ready: number; outputFrames: number; fps: number },
  d: Pick<Delivery, 'depth' | 'sound' | 'codec'>, free: number,
) {
  const pixels = s.width * s.height, precision = d.depth === 16 ? 6 : 3;
  const cache = Math.max(0, s.total - s.ready) * (Math.ceil(pixels * precision * 1.01) + 4096);
  const bytes = d.codec === 'ffv1' ? precision * 1.15 : d.codec === 'prores' ? 1.5 : 0.5;
  const audio = d.sound ? Math.ceil(s.outputFrames / s.fps) * 48000 * 2 * 4 * 3 : 0;
  const output = Math.ceil(pixels * s.outputFrames * bytes) + audio + (1 << 20);
  const reserve = 2 * 2 ** 30;
  return { cache, output, reserve, free, fits: free >= cache + output + reserve };
}
