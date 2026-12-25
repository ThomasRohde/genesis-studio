import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { posterTime } from './posters.ts';
import type { Session } from './session.ts';
import { shippedPoster } from './shipped-posters.ts';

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
  useEffect(() => {
    if (!live) return;
    const detach = s.attach(canvas.current!);
    return () => { detach(); for (const f of back) f(); };
  }, [live]);
  // The canvas shows what was drawn into it last, so it stays out of sight until the first picture is in it.
  useEffect(() => { if (live && !s.waiting && !there) return s.onTick(() => { if (s.pictureSize) setThere(true); }); }, [live, s.waiting, there]);
  useEffect(() => {
    if (!alive || !there) return;
    // It rests while somebody looks at the scenes below.
    const o = new IntersectionObserver(([e]) => { if (s.document === d) s.set({ playing: e.isIntersecting }); }, { threshold: 0.15 });
    const wait = setTimeout(() => o.observe(box.current!), 700);
    return () => { clearTimeout(wait); o.disconnect(); if (s.document === d) s.set({ playing: false }); };
  }, [alive, there]);
  return <div class="living" ref={box} style={{ '--ratio': s.ratio }} aria-hidden="true">
    {drawn && <img src={drawn} alt="" />}
    {live && <canvas ref={canvas} class={there ? 'there' : ''} />}
  </div>;
}
