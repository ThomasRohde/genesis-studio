/**
 * The few things that the menu of the studio cannot do itself. The page asks for them by name, see src/preload.cjs. Scenes run in the
 * same page and can ask too, so a name is all that is passed, no order gives an answer, and an order needs a real click or key press.
 */
export const ORDERS = ['window.new', 'folder.open', 'download.show', 'quit', 'zoom.in', 'zoom.out', 'zoom.reset', 'fullscreen', 'devtools', 'agents.claude', 'agents.codex', 'agents.json', 'agents.signin.claude', 'agents.signin.codex', 'agents.signin.antigravity', 'updates.search', 'licences.open', 'about'] as const;
export type Order = (typeof ORDERS)[number];
export const isOrder = (x: unknown): x is Order => (ORDERS as readonly unknown[]).includes(x);

/** What Chromium tells about the mouse and the keyboard. An event that a script made up never comes here. */
export interface Input { readonly type: string; readonly modifiers?: readonly string[] }
const DOWN = ['mouseDown', 'rawKeyDown', 'keyDown', 'touchStart', 'pointerDown'], UP = ['mouseUp', 'keyUp', 'touchEnd', 'pointerUp'], SECOND = 1000;
/** One press allows one order, for a second after the button or key went down or came up. */
export class Presses {
  private at = -Infinity;
  private used = true;
  see(i: Input, now: number): void {
    if (DOWN.includes(i.type) && !i.modifiers?.some((m) => m.toLowerCase() === 'isautorepeat')) { this.at = now; this.used = false; } else if (UP.includes(i.type)) this.at = now;
  }
  /** True once for each press. */
  take(now: number): boolean { if (this.used || now - this.at > SECOND) return false; this.used = true; return true; }
}
