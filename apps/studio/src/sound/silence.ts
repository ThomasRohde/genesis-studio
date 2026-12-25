/**
 * Decides when a scene that plays slower than real time makes the sound silent, and when the sound may come back. Asked for every picture, it
 * hears about hiccups that last for one picture. Following each of them would tear holes into the sound, so it waits before it changes anything.
 */
export class Silence {
  /** The scene is too slow now, or was a moment ago. */
  on = false;
  private playing = false; private at = 0;
  /** How long the scene has been slow, or quick, without a break, and how long the sound has been free to play. */
  private slow = 0; private quick = 0; private free = 0;
  private wait = CALM_MS;

  /** Another scene is open, and nothing is known about it yet. */
  forget(): void { this.on = this.playing = false; this.wait = CALM_MS; }
  /** The state after a picture was drawn at `now`, in milliseconds. */
  tick(now: number, playing: boolean, behind: boolean): boolean {
    // A window in the background draws nothing for a while, and that is no proof that the scene is quick.
    const ms = Math.min(LONGEST_MS, Math.max(0, now - this.at)), started = playing && !this.playing;
    this.at = now; this.playing = playing;
    if (!playing) return this.on;
    // Nothing sounds yet at the first picture, so a slow scene does not even begin.
    if (started) { this.on = behind; this.slow = this.quick = this.free = 0; return this.on; }
    this.slow = behind ? this.slow + ms : 0; this.quick = behind ? 0 : this.quick + ms;
    if (this.on) {
      if (this.quick >= this.wait) { this.on = false; this.free = 0; }
      return this.on;
    }
    this.free += ms;
    if (this.free >= STEADY_MS) this.wait = CALM_MS;
    if (behind && (this.free < EARLY_MS || this.slow >= PATIENCE_MS)) {
      // It came back too soon. A scene that moves around the limit has to be quick for twice as long the next time.
      if (this.free < STEADY_MS) this.wait = Math.min(MOST_MS, this.wait * 2);
      this.on = true; this.quick = 0;
    }
    return this.on;
  }
}
/** Quick for this long, and the sound comes back. */
export const CALM_MS = 1000;
/** The longest wait of a scene that keeps falling behind. */
export const MOST_MS = 16_000;
/** Slow for this long, and the sound goes. Until then it leads, and the picture leaps to where it is. */
export const PATIENCE_MS = 250;
/** Within this time after the start there is no patience, because a scene that is always slow would be heard for a moment each time. */
const EARLY_MS = 500;
/** Free of trouble for this long, and what was before is forgotten. */
const STEADY_MS = 10_000;
const LONGEST_MS = 250;
