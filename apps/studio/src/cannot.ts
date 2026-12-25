import { toDiagnostics, type Diagnostic } from '@genesis/sdk';

/** What a person reads when the studio cannot draw: what is the matter, and what they can do about it. */
export interface Cannot { readonly title: string; readonly why: string; readonly help: readonly string[] }
export interface Around { /** The desktop app brings its own browser, so advice about another browser would lead nowhere. */ readonly desktop: boolean; readonly secure: boolean }

const DRIVER = 'Install the newest driver for your graphics card from the web page of its maker, and restart the computer.';
const BROWSER = 'Use a current Chrome or Edge.';

/** Words for a start that failed. */
export function whyNot(error: unknown, { desktop, secure }: Around): Cannot {
  const [d] = toDiagnostics(error);
  switch (d.code) {
    case 'gpu.unavailable': return { title: 'Genesis Studio needs WebGPU', why: 'It draws with the graphics card, and this window offers no way to reach it.',
      help: desktop ? [DRIVER] : secure ? [BROWSER] : ['Open the studio at the address that the terminal shows. It starts with http://127.0.0.1 or http://localhost.'] };
    case 'gpu.no-adapter': return { title: 'No graphics card was found', why: 'Genesis Studio draws with the graphics card through WebGPU. This computer has none that can do that, or its driver is too old.',
      help: [DRIVER, ...(desktop ? [] : [`${BROWSER} Turn on "Use graphics acceleration when available" in its settings, under System.`])] };
    case 'gpu.no-device': return { title: 'The graphics card did not start', why: `It was found, but it refused to work: ${d.message}`, help: ['Close other programs that use the graphics card, such as games, and start the studio again.', DRIVER] };
    default: return { title: 'The studio did not start', why: d.message, help: ['Load the window again. If it still does not start, the console of this window says more.'] };
  }
}

/** What a problem over the picture says first. Nobody planned the errors with the code "internal", so their own words need some around them. */
export function problemSays(p: Pick<Diagnostic, 'code' | 'message'>): string {
  if (p.code !== 'internal') return p.message;
  return /Instance (reference no longer exists|dropped)|device (is|was) (lost|destroyed)/i.test(p.message) ? 'The graphics card stopped. The studio starts again by itself.' : `Something in the studio did not work: ${p.message}`;
}

/** Words for a card that stopped again and again. Loading the page once more would only repeat it. */
export const KEEPS_STOPPING: Cannot = {
  title: 'The graphics card keeps stopping', why: 'It stopped three times in a short while. The last scene may be too heavy for it, or another program takes its power or memory.',
  help: ['Close other programs that use the graphics card.', 'Start with the small test scene. Your own scene is not lost: open it again from the start page.', DRIVER],
};
const WINDOW_MS = 120_000, MOST = 3;
/** The times at which the card stopped lately, with this one, and whether it is time to give up. */
export function stops(before: string | null, now: number): { readonly kept: string; readonly enough: boolean } {
  let old: unknown = null; try { old = JSON.parse(before ?? '[]'); } catch { /* It begins to count again. */ }
  const at = [...(Array.isArray(old) ? old : []).filter((t): t is number => typeof t === 'number' && t <= now && now - t < WINDOW_MS), now];
  return { kept: JSON.stringify(at), enough: at.length >= MOST };
}

/** Words for something that the card reported while it drew. The picture can be black or incomplete then. */
export const cardSays = (message: string): string => (/out of memory|out-of-memory/i.test(message)
  ? 'The graphics card has no memory left, so the picture can be incomplete. Close other programs that use it, or open a smaller scene.'
  : `The graphics card refused a part of this picture, so it can be incomplete. It says: ${message.split('\n')[0].slice(0, 240)}`);

/** The page for all of them. Only text goes in, never markup. */
export function showCannot(root: HTMLElement, c: Cannot, buttons: readonly { readonly label: string; readonly run: () => void }[] = []): void {
  const box = document.createElement('div'), add = (tag: string, text: string, into: HTMLElement = box): HTMLElement => { const p = document.createElement(tag); p.textContent = text; into.append(p); return p; };
  box.className = 'fatal'; box.setAttribute('role', 'alert');
  add('h1', c.title); add('p', c.why);
  if (c.help.length === 1) add('p', c.help[0]); else { const list = add('ul', ''); for (const h of c.help) add('li', h, list); }
  if (buttons.length) { const row = document.createElement('p'); row.className = 'fatal-buttons'; for (const b of buttons) (add('button', b.label, row) as HTMLButtonElement).onclick = b.run; box.append(row); }
  root.replaceChildren(box);
}
