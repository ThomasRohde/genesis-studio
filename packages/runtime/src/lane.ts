type Job = () => Promise<void>;

/**
 * Runs jobs for the GPU one at a time. Those that somebody waits for go first, in call order. Small pictures beside the work go
 * `later`: one of them starts only when nothing else waits, so a long row of them cannot hold up the picture of the open scene.
 */
export class Lane {
  private readonly first: Job[] = [];
  private readonly later: Job[] = [];
  private busy = false;
  private restUntil = 0;

  /** Holds the small pictures back for a while, or no longer with 0. Work that somebody waits for goes on. */
  rest(ms: number): void { this.restUntil = ms > 0 ? Math.max(this.restUntil, performance.now() + ms) : 0; }

  run<T>(job: () => Promise<T>, later = false): Promise<T> {
    return new Promise<T>((yes, no) => {
      (later ? this.later : this.first).push(async () => { try { yes(await job()); } catch (e) { no(e as Error); } });
      if (!this.busy) { this.busy = true; void this.work(); }
    });
  }
  private async work(): Promise<void> {
    await Promise.resolve(); // whoever asks in the same moment still counts
    for (;;) {
      while (!this.first.length && this.later.length && performance.now() < this.restUntil) await new Promise((r) => setTimeout(r, 50));
      const job = this.next();
      if (!job) break;
      await job();
      // A view that draws again and again asks for its next turn a moment after the last one, and would otherwise always lose to the row.
      if (!this.first.length && this.later.length) await new Promise((r) => setTimeout(r, 0));
    }
    this.busy = false;
  }
  private next(): Job | undefined { return this.first.shift() ?? this.later.shift(); }
}
