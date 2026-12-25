import { decodeModel } from '@genesis/geometry/model';
import { createLibrary } from '@genesis/library';
import { Engine, modelMissing } from '@genesis/runtime';
import { toDiagnostics } from '@genesis/sdk';
import { models, scene, start as from, track } from 'virtual:genesis/scene';
import { dolly, fly, freeFrom, orbit, poseOf, type FreeCamera } from '../ui/view.ts';
import { Picture } from './picture.ts';
import { Sound } from './sound.ts';

/** One scene in a page of its own. It draws the scene from its code, live, and needs neither the studio nor the net. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const stage = $('stage'), canvas = $<HTMLCanvasElement>('picture'), play = $<HTMLButtonElement>('play'), when = $<HTMLInputElement>('time'), hear = $<HTMLButtonElement>('sound'), film = $<HTMLButtonElement>('film'), full = $<HTMLButtonElement>('full');
const HIDE_MS = 2500, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tell = (text: string): void => { $('says').textContent = text; $('says').hidden = !text; };

let time = from, playing = !still, free: FreeCamera | null = null, held = false;
const pressed = (b: HTMLButtonElement, on: boolean, name: string): void => { b.dataset['on'] = String(on); b.title = name; b.setAttribute('aria-label', name); };
function show(): void {
  pressed(play, playing, playing ? 'Stop' : 'Play'); film.hidden = !free;
  pressed(full, document.fullscreenElement !== null, document.fullscreenElement ? 'Leave the full screen' : 'Full screen');
}
/** The picture fills the window as far as the cameras of the scene allow, and never cuts away much. */
function fit(): void {
  const [x, y] = scene.aspect ?? [16, 9], { clientWidth: w, clientHeight: h } = document.documentElement, a = Math.min((x / y) * 1.25, Math.max((x / y) * 0.8, w / h)), width = Math.min(w, h * a);
  stage.style.width = `${Math.round(width)}px`; stage.style.height = `${Math.round(width / a)}px`;
}

async function start(): Promise<void> {
  if (!navigator.gpu) throw new Error('This browser cannot draw the scene live, because it has no WebGPU. A recent Chrome, Edge, Firefox or Safari can.');
  tell('The scene is built from its code…');
  const bytes = (id: string): Uint8Array<ArrayBuffer> => { const b = models[id]; if (!b) throw modelMissing(id); return Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); };
  const engine = await Engine.create(createLibrary(), () => tell('The graphics card stopped. Load the page again.'), async (id) => decodeModel(id, bytes(id)));
  engine.open(scene);
  const picture = new Picture(engine, canvas), sound = track ? new Sound(engine, scene, track) : null, { duration } = scene;
  when.max = String(duration);

  // ---------------------------------------------------------------- what a person does
  const steer = (f: (c: FreeCamera) => FreeCamera): void => {
    if (free) { free = f(free); return; }
    void engine.exclusive(async () => { const c = await engine.cook(time); free ??= freeFrom(c.pose(c.shotAt(time)!, time)); }).then(() => { free = f(free!); show(); });
  };
  const points = new Map<number, { x: number; y: number }>();
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); points.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => points.delete(e.pointerId));
  canvas.addEventListener('pointermove', (e) => {
    const was = points.get(e.pointerId);
    if (!was) return;
    const other = [...points].find(([id]) => id !== e.pointerId)?.[1], dx = e.clientX - was.x, dy = e.clientY - was.y;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (other) { const far = (p: { x: number; y: number }): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y)); steer((c) => dolly(c, far(was) / far({ x: e.clientX, y: e.clientY }))); return; }
    if (dx || dy) steer((c) => { const k = 36 / c.focalLength / canvas.clientWidth; return e.shiftKey || (e.buttons & 6) !== 0 ? fly(c, -dx * k, dy * k, 0) : orbit(c, -dx * 0.25, dy * 0.25); });
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); steer((c) => dolly(c, Math.exp(e.deltaY * 0.0008))); }, { passive: false });
  const toggle = (): void => { playing = !playing; show(); };
  const back = (): void => { free = null; show(); };
  const screen = (): void => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined); };
  play.onclick = toggle; film.onclick = back; full.onclick = screen;
  when.oninput = () => { time = Math.min(duration - 1 / scene.fps, Number(when.value)); };
  when.onpointerdown = () => { held = true; }; when.onpointerup = when.onpointercancel = () => { held = false; };
  hear.hidden = !sound;
  const listen = async (): Promise<void> => {
    if (!sound) return;
    const on = !sound.on;
    pressed(hear, on, on ? 'Sound off' : 'Sound on'); hear.dataset['busy'] = 'true';
    try { await sound.turn(on); } catch { hear.hidden = true; } finally { delete hear.dataset['busy']; }
  };
  hear.onclick = () => void listen(); pressed(hear, false, 'Sound on');
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const does = { ' ': e.target instanceof HTMLButtonElement ? undefined : toggle, f: screen, m: () => void listen(), Escape: free ? back : undefined }[e.key];
    if (does) { e.preventDefault(); does(); }
  });
  document.addEventListener('fullscreenchange', show);
  addEventListener('resize', fit);
  let hide = 0;
  const wake = (): void => { document.body.classList.remove('quiet'); clearTimeout(hide); hide = window.setTimeout(() => { if (playing) document.body.classList.add('quiet'); }, HIDE_MS); };
  for (const what of ['pointermove', 'pointerdown', 'keydown'] as const) addEventListener(what, wake);

  // ---------------------------------------------------------------- the clock
  let last = performance.now(), first = true, silent = false;
  for (;;) {
    const now = await new Promise<number>((r) => requestAnimationFrame(r)), dt = Math.min(picture.heavy ? 1 / scene.fps : 0.1, Math.max(0, (now - last) / 1000)), runs = playing && !held && !first;
    last = now;
    const led = sound?.lead(time, runs, picture.heavy) ?? null;
    if (!first && silent !== (sound?.silent ?? false)) { silent = !silent; tell(silent ? 'The scene plays slower than its sound on this computer, so it is silent for now.' : ''); }
    if (runs) time = (led ?? time + dt) % duration;
    if (!held) when.value = String(time);
    const at = playing ? time : Math.round(time * scene.fps) / scene.fps;
    const { shown, more } = await engine.exclusive(() => picture.draw({ time: at, playing, camera: free && poseOf(free) }));
    if (first && shown) { first = false; last = performance.now(); document.body.classList.add('live'); tell(''); wake(); }
    if (!more && !playing) await new Promise((r) => setTimeout(r, 60));
  }
}
fit(); show();
start().catch((e: unknown) => { document.body.classList.add('still'); tell(e instanceof Error && e.constructor === Error ? e.message : toDiagnostics(e).map((d) => `${d.message}.`).join(' ')); });
