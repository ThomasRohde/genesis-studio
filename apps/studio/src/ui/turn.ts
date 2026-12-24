import type { monaco } from '../code/monaco.ts';
import { stepOf, type Digits } from '../code/probe.ts';

/** Something whose numbers can be turned while a picture follows. */
export interface Turner {
  /** The number at a place of the text, when it may change. */
  numberAt(at: number): Digits | null;
  /** The value while somebody turns it. */
  readonly turned: number | null;
  grab(d: Digits): boolean; drag(value: number): void; release(): void;
}
/** Alt and a drag on a number of the code. */
export function dragNumbers(e: monaco.editor.IStandaloneCodeEditor, parent: HTMLElement, t: Turner): void {
  const start = (m: PointerEvent): void => {
    if (!m.altKey || m.button !== 0) return;
    const at = e.getTargetAtClientPoint(m.clientX, m.clientY)?.position, model = e.getModel(), d = at && model ? t.numberAt(model.getOffsetAt(at)) : null;
    if (!at || !d) return;
    m.preventDefault(); m.stopPropagation();
    e.setPosition(at); e.focus();
    if (!t.grab(d)) return;
    const x0 = m.clientX, step = stepOf(d), move = (n: PointerEvent): void => t.drag(d.value + Math.round((n.clientX - x0) / (d.whole ? 8 : 2)) * step);
    const up = (): void => { parent.removeEventListener('pointermove', move, true); for (const end of ['pointerup', 'pointercancel']) parent.removeEventListener(end, up, true); parent.classList.remove('dragging'); t.release(); };
    parent.setPointerCapture(m.pointerId); parent.classList.add('dragging');
    parent.addEventListener('pointermove', move, true); for (const end of ['pointerup', 'pointercancel']) parent.addEventListener(end, up, true);
  };
  parent.addEventListener('pointerdown', start, true);
  // Monaco also listens to the mouse, and Alt would give it a second cursor.
  parent.addEventListener('mousedown', (m) => { if (t.turned !== null) { m.preventDefault(); m.stopPropagation(); } }, true);
}
