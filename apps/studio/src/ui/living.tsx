import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { posterTime } from './posters.ts';
import type { Session } from './session.ts';
import { shippedPoster } from './shipped-posters.ts';

/** The scene rests when nobody has touched the page for this long, and goes on at the next touch. */
const AWAY_MS = 40_000, TOUCHES = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus'] as const;
const back = new Set<() => void>();
/** The picture of the workspace has to take its place again after the start page has used it. */
export function onPictureBack(f: () => void): () => void { back.add(f); return () => { back.delete(f); }; }

/**
 * The open scene, large and moving, behind the start page. A drawn picture of it stands there from the first moment, and the live one takes
 * over at the same instant of the scene. A scene that the quick preview cannot show, or that has to be simulated first, keeps the drawn one.
 * `moves` is false when the start page opens over work that goes on: the scene then rests, and its sound does not start.
 */
export function Living({ session: s, moves }: { session: Session; moves: boolean }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [d] = useState(s.document), [there, setThere] = useState(false);
  const drawn = shippedPoster(d, true), cooked = s.cooked?.document === d, runs = d.nodes.some((n) => { try { return s.engine.registry.resolve(n.generator).temporal === 'stateful'; } catch { return false; } });
  const heavy = runs || (cooked && s.onlyTraced), live = cooked && !(heavy && drawn), alive = live && !heavy && moves && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => { if (moves && !runs && s.time === 0) s.seek(posterTime(d)); }, []);
  useEffect(() => { s.calm = true; return () => { s.calm = false; }; }, []);
  useEffect(() => {
    if (!live) return;
    const detach = s.attach(canvas.current!);
    return () => { detach(); for (const f of back) f(); };
  }, [live]);
  // The canvas shows what was drawn into it last, so it stays out of sight until the first picture is in it.
  useEffect(() => { if (live && !s.waiting && !there) return s.onTick(() => { if (s.pictureSize) setThere(true); }); }, [live, s.waiting, there]);
  useEffect(() => {
    if (!alive || !there) return;
    // It moves only for somebody who is there: the window is in front, the scene is in view, and the mouse or a key moved a moment ago.
    let seen = false, touched = performance.now();
    const tell = (): void => { const playing = seen && document.hasFocus() && !document.hidden && performance.now() - touched < AWAY_MS; if (s.document === d && s.playing !== playing) s.set({ playing }); };
    const touch = (): void => { touched = performance.now(); tell(); };
    const o = new IntersectionObserver(([e]) => { seen = e.isIntersecting; tell(); }, { threshold: 0.15 });
    const wait = setTimeout(() => o.observe(box.current!), 700), clock = setInterval(tell, 1000);
    for (const e of TOUCHES) addEventListener(e, touch, { passive: true, capture: true });
    addEventListener('blur', tell); document.addEventListener('visibilitychange', tell);
    return () => {
      clearTimeout(wait); clearInterval(clock); o.disconnect(); removeEventListener('blur', tell); document.removeEventListener('visibilitychange', tell);
      for (const e of TOUCHES) removeEventListener(e, touch, { capture: true });
      if (s.document === d) s.set({ playing: false });
    };
  }, [alive, there]);
  return <div class="living" ref={box} style={{ '--ratio': s.ratio }} aria-hidden="true">
    {drawn && <img src={drawn} alt="" />}
    {live && <canvas ref={canvas} class={there ? 'there' : ''} />}
  </div>;
}
