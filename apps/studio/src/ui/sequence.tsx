import type { JSX } from 'preact';
import { useEffect, useRef, useReducer, useState } from 'preact/hooks';
import { timecode, type CutEdit, type Placed } from '@genesis/agent/sequence';
import type { SceneCard } from '@genesis/agent/production';
import { SoundRows, stackLanes } from './sound-rows.tsx';
import { cutting, thumbnail, type Cutting } from './cut.ts';
import { Dialog, NumberField, useSession } from './parts.tsx';
import type { Session } from './session.ts';
import './sequence.css';

type Props = { session: Session };
export function useCut(session: Session): Cutting {
  const s = useSession(session), c = cutting(s), [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => c.subscribe(() => tick(undefined as never)), [c]);
  return c;
}
function Still({ c, scene, shot, at, large }: { c: Cutting; scene: SceneCard; shot: string; at: number; large?: boolean }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null), [stage, show] = useState<'drawing' | 'done' | 'failed'>('drawing');
  const [a, b] = c.film.scenes[0].aspect ?? [16, 9], longest = large ? 704 : 192;
  const w = Math.max(16, 2 * Math.round(longest * a / Math.max(a, b) / 2));
  const h = Math.max(16, 2 * Math.round(longest * b / Math.max(a, b) / 2));
  // During an audition finish one guide frame before requesting the latest one. A debounce
  // on every tick would cancel every frame until the music stopped.
  const instant = large && c.ears.active ? undefined : at;
  const latest = useRef(at); latest.current = at;
  useEffect(() => {
    let live = true, handle = 0, last = -1;
    const surface = canvas.current!;
    if (instant !== undefined || !large) {
      show('drawing'); surface.getContext('2d')?.clearRect(0, 0, w, h);
    }
    const start = () => {
      if (!live) return;
      const t = latest.current;
      if (t === last) { handle = window.setTimeout(start, 90); return; }
      last = t;
      void thumbnail(c.s, scene, shot, t, w, h, () => live).then((pixels) => {
        if (!live) return;
        show('done'); surface.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), w, h), 0, 0);
        if (instant === undefined) handle = window.setTimeout(start, 70);
      }, () => { if (live) show('failed'); });
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); handle = window.setTimeout(start, instant === undefined ? 0 : large ? 95 : 15); }
    });
    observer.observe(surface);
    return () => { live = false; clearTimeout(handle); observer.disconnect(); };
  }, [c, scene.picture, shot, instant, w, h]);
  return <><canvas class={stage === 'drawing' ? 'cut-loading' : ''} ref={canvas} width={w} height={h} role="img" aria-label={scene.title + ' · ' + shot} />{stage === 'failed' && <small>Preview unavailable</small>}{large && stage === 'drawing' && <small role="status">Drawing this frame…</small>}</>;
}

export function Shots({ session }: Props): JSX.Element {
  const c = useCut(session), s = c.s;
  useEffect(() => { void c.d.sync(); }, [s.document.name, s.project?.hash, s.unsaved]);
  if (!c.live) return <Start s={s} />;
  const { scenes, fps } = c.film;
  const insert = async (scene: SceneCard, shot: string, before?: string) => {
    await c.change([{ op: 'insert', scene: scene.id, shot, before }], 'new'); s.views.show('sequence');
  };
  return <div class="shot-list" aria-label="Shot browser">
    {scenes.map((scene) => <section key={scene.id}>
      <div class="shot-head"><h3>{scene.title}</h3>
        <button disabled={c.blocked || !scene.shots.length} onClick={() => {
          void c.change(scene.shots.map((x) => ({ op: 'insert', scene: scene.id, shot: x.id })), 'last');
          s.views.show('sequence');
        }}>Add all</button></div>
      {scene.shots.map((x) => <div key={x.id} class="shot-choice" draggable onDragStart={(e) => {
        e.dataTransfer!.setData('application/genesis-shot', JSON.stringify([scene.id, x.id]));
      }}>
        <Still c={c} scene={scene} shot={x.id} at={x.start + (x.end - x.start) * 0.34} />
        <div><b>{x.label ?? x.id}</b><small>{timecode(Math.round(x.end * fps) - Math.round(x.start * fps), fps)}</small>
          <div class="reel-actions"><button title="Add at the end" aria-label={`Add ${x.label ?? x.id}`} disabled={c.blocked} onClick={() => void insert(scene, x.id)}>Add</button>
            {c.current && <button title="Insert before the selected clip" disabled={c.blocked} onClick={() => void insert(scene, x.id, c.current!.clip.id)}>Insert</button>}</div>
        </div></div>)}
    </section>)}
    {c.d.pending && <button onClick={() => void c.d.saveScene()}>Save scene first</button>}
    <button onClick={() => s.views.show('production')}>Manage scenes</button>
  </div>;
}
function Start({ s }: { s: Session }): JSX.Element {
  return <div class="cut-start"><button onClick={() => s.views.show('production')}>Open Production</button><span>Start or choose a film to cut its shots together.</span></div>;
}

function keys(c: Cutting, e: KeyboardEvent): void {
  const el = e.target as HTMLElement;
  if (el.closest('input:not([type=range]),select,textarea,dialog')) return;
  if (el.matches('input[type=range]') && e.key !== ' ' && !e.ctrlKey && !e.metaKey) return;
  const step = e.shiftKey ? 10 : 1;
  if ((e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
    const op = e.shiftKey || e.key.toLowerCase() === 'y' ? 'redo' : 'undo';
    if (c.film[op] && !c.blocked) void c.d.modify('production.history', { op });
  } else if (e.key === 'ArrowLeft') c.seek(c.frame - step);
  else if (e.key === 'ArrowRight') c.seek(c.frame + step);
  else if (e.key === 'Home') c.seek(0);
  else if (e.key === 'End') c.seek(c.film.timing.total - 1);
  else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) c.toggle();
  else return;
  e.stopPropagation(); e.preventDefault();
}

export function Monitor({ session }: Props): JSX.Element {
  const c = useCut(session), v = useRef<HTMLVideoElement>(null), url = c.preview?.url, here = c.current;
  const visible = c.s.views.shown.has('monitor');
  useEffect(() => {
    const video = v.current;
    if (!video || !url || !visible) { if (!visible && c.video) c.pause(); return; }
    c.video = video;
    let id = 0;
    const tick = () => { if (!video.paused && !c.ears.active) c.clock(video.currentTime); id = requestAnimationFrame(tick); };
    tick();
    const start = () => {
      if (!c.live) return;
      video.currentTime = c.frame / c.film.fps;
      c.play();
    };
    if (video.readyState) start(); else video.addEventListener('loadedmetadata', start, { once: true });
    return () => { cancelAnimationFrame(id); video.removeEventListener('loadedmetadata', start); c.pause(); c.video = null; c.tick(); };
  }, [c, url, visible]);
  if (!here) return <Start s={session} />;
  const { frame, clip } = here, f = c.film, scene = f.scenes.find((s) => s.id === clip.scene);
  return <div class="cut-screen" tabIndex={0} onKeyDown={(e) => keys(c, e)}>
    <div class="cut-picture">{url ? <video key={url} ref={v} src={url} playsinline onClick={() => c.toggle()}
      onPlay={() => { c.playing = !c.ears.active; c.tick(); }} onPause={() => { c.playing = false; c.tick(); }}
      onEnded={() => { if (!c.ears.active) c.seek(f.timing.total - 1, false); }} onError={() => { c.error = 'This preview cannot be opened. Check Renders.'; c.tick(); }} />
      : scene && <Still c={c} scene={scene} shot={clip.shot} at={frame / f.fps} large />}</div>
    <div class="cut-foot"><time>{timecode(c.frame, f.fps)}</time><span>{url ? 'Film preview' : c.ears.active ? 'Shot guide' : 'Source frame'} · {scene?.title} · {timecode(frame, f.fps)}</span>
      <button disabled={c.blocked} onClick={() => { c.pause(); c.d.review(c.frame, undefined, true); }}>Comment here</button>
      {url ? <button onClick={() => void v.current?.requestFullscreen()}>Full screen</button> : <button onClick={() => c.camera(clip)}>Edit camera</button>}</div>
  </div>;
}

type Question = 'mark' | 'finish' | null;
export function Sequence({ session }: Props): JSX.Element {
  const c = useCut(session), s = c.s, [ask, setAsk] = useState<Question>(null), [zoom, setZoom] = useState(1);
  useEffect(() => { void c.d.sync(); }, [s.document.name, s.project?.hash, s.unsaved]);
  useEffect(() => { void c.inspect(); }, [c, c.d.film?.base]);
  if (!c.live) return <Start s={s} />;
  const { film: f, frame, current, job, status, d } = c, { total, clips } = f.timing, fps = f.fps;
  const blocked = c.blocked || !!f.problems.length, err = d.error || c.error;
  const history = (['undo', 'redo'] as const).map((op) => <button key={op} disabled={c.blocked || !f[op]} title={f[op]} aria-label={op === 'undo' ? 'Undo sequence or film edit' : 'Redo sequence or film edit'} onClick={() => void d.modify('production.history', { op })}>{op === 'undo' ? '↶' : '↷'}</button>);
  const showShots = () => s.views.show('shots');
  if (!total) return <div class="cut-start">
    {f.undo && history}
    {d.pending && <button class="main" onClick={() => void d.saveScene()}>Save scene</button>}
    <strong>First cut</strong><span>Choose an angle or add the shots as they are in the scene.</span>
    <button class="main" onClick={showShots}>Browse shots</button>
    {d.here && <button disabled={blocked} onClick={() => void c.change(d.here!.shots.map((x) => ({ op: 'insert', scene: d.here!.id, shot: x.id })), 'new')}>Add this scene</button>}
    {err && <span class="error">{err}</span>}
  </div>;
  const selected = current!.clip;
  return <div class="cut-editor" aria-label="Sequence editor" tabIndex={0} onKeyDown={(e) => keys(c, e)}>
    <div class="cut-tools">
      <button onClick={showShots}>+ Shots</button>{history}
      <button onClick={() => c.ears.open()} aria-pressed={s.views.shown.has('mixer')} title="Edit the soundtrack at the film playhead">Soundtrack</button>
      <button class="main" onClick={() => c.toggleFilm()} disabled={!c.preview && (blocked || c.busy)}>{c.playing ? 'Pause film' : c.preview ? 'Play film' : 'Make preview'}</button>
      <button title="Previous frame" aria-label="Previous film frame" onClick={() => c.seek(frame - 1)}>−1</button>
      <button title="Next frame" aria-label="Next film frame" onClick={() => c.seek(frame + 1)}>+1</button>
      <time>{timecode(frame, fps)} <small>/ {timecode(total, fps)}</small></time>
      <button onClick={() => { c.pause(); setAsk('mark'); }} disabled={c.blocked}>Mark</button>
      {f.sequence.moments.length > 0 && <select aria-label="Named moments" value="" onChange={(e) => { if (e.currentTarget.value) c.seek(Number(e.currentTarget.value)); e.currentTarget.value = ''; }}>
        <option value="">Moments</option>{f.sequence.moments.map((m) => <option key={m.frame} disabled={m.frame >= total} value={m.frame}>{timecode(m.frame, fps)} · {m.title}</option>)}
      </select>}
      <select aria-label="Timeline zoom" value={zoom} onChange={(e) => setZoom(+e.currentTarget.value)}>{[1, 2, 4, 8, 16].map((n) => <option value={n} key={n}>{n === 1 ? 'Fit' : n + '×'}</option>)}</select>
      <span class="cut-space" />
      {c.busy ? <><span role="status">{job ? job.done === job.total ? 'Writing film…' : `${job.done} / ${job.total} frames${job.secondsLeft ? ` · ${job.secondsLeft} s left` : ''}` : 'Preparing…'}</span>
        {job && <button onClick={() => void c.stop()}>Stop render</button>}</> :
        <small>{status ? status.ready === status.total ? 'Preview frames ready' : `${status.total - status.ready} preview frames to draw` : ''}</small>}
      {d.pending && <button class="main" onClick={() => void d.saveScene()}>Save scene</button>}
      <button disabled={blocked || c.busy} onClick={() => { c.pause(); setAsk('finish'); }}>Export film</button>
    </div>
    {err && <div class="cut-alert" role="alert">{err} <button onClick={() => { c.error = ''; void d.refresh(f.id); }}>Refresh</button></div>}
    {f.sequence.moments.filter((m) => m.frame >= total).map((m) => <p key={m.frame} class="cut-outside">{m.title} is past the end of the cut.
      <button disabled={c.blocked} onClick={() => void c.change([{ op: 'unmark', frame: m.frame }])}>Remove moment</button></p>)}
    <Rail c={c} zoom={zoom} />
    {s.views.shown.has('mixer') ? <div class="cut-tools cut-mix-hint">
      <button onClick={() => s.views.show(window.innerWidth < 900 ? 'monitor' : 'agent')}>Edit picture</button>
      {c.ears.active && <button onClick={() => c.ears.pause()}>Pause mix</button>}
      <span>{f.lanes.length ? 'Select a sound to edit it. Drag a separate track to move it.' : 'Add a track in the Mixer.'}</span>
    </div> : <Trim key={selected.id} c={c} clip={selected} index={clips.indexOf(selected)} />}
    {ask && <Details c={c} kind={ask} close={() => setAsk(null)} />}
  </div>;
}

function Rail({ c, zoom }: { c: Cutting; zoom: number }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null);
  const { timing, sequence, scenes, fps } = c.film, { total, clips } = timing;
  const pct = (n: number) => `${n * 100 / total}%`;
  const n = Math.min(256, Math.max(1, Math.floor(total / fps))), step = Math.max(1, Math.ceil(n / (10 * zoom))) * fps;
  const [trim, dragging] = useState<{ id: string; frames: number } | null>(null);
  const at = (x: number) => {
    const rect = line.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.floor(total * (x - rect.left) / rect.width)));
  };
  useEffect(() => {
    const scroll = box.current!;
    const left = c.frame / total * scroll.scrollWidth;
    if (left < scroll.scrollLeft || left > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = left - scroll.clientWidth * 0.3;
  }, [c.frame, zoom]);
  const drop = (e: DragEvent) => {
    if (c.blocked || !e.dataTransfer) return;
    e.preventDefault();
    const t = at(e.clientX), before = clips.find((x) => t < (x.at + x.until) / 2)?.id;
    const id = e.dataTransfer.getData('application/genesis-clip');
    if (clips.some((x) => x.id === id)) void c.change([{ op: 'move', clip: id, before }], id);
    else try {
      const [scene, shot] = JSON.parse(e.dataTransfer.getData('application/genesis-shot'));
      if (scenes.find((s) => s.id === scene)?.shots.some((x) => x.id === shot)) void c.change([{ op: 'insert', scene, shot, before }], 'new');
    } catch { /* a different kind of file */ }
  };
  const drag = (e: PointerEvent, clip: Placed, start: boolean) => {
    if (c.blocked || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const a = e.clientX, el = e.currentTarget as HTMLElement, base = c.film.base;
    el.setPointerCapture(e.pointerId);
    const delta = (x: number) => Math.round((x - a) * total / line.current!.getBoundingClientRect().width);
    el.onpointermove = (ev) => dragging({ id: clip.id, frames: clip.frames + (start ? -1 : 1) * delta(ev.clientX) });
    el.onlostpointercapture = () => { dragging(null); el.onpointermove = el.onpointerup = null; };
    el.onpointerup = (ev) => {
      const d = delta(ev.clientX); if (!d || c.film.base !== base) return;
      const from = clip.from + (start ? d : 0), frames = clip.frames + (start ? -d : d);
      if (from >= 0 && frames >= 1) void c.change([{ op: 'update', clip: clip.id, from, frames }], clip.id);
    };
  };
  const mixing = c.s.views.shown.has('mixer'), rows = mixing ? stackLanes(c.film.lanes) : [];
  return <div ref={box} class="cut-scroll">
    <div ref={line} class={mixing ? 'cut-line with-mix' : 'cut-line'} style={{ width: pct(total * zoom), ...(mixing ? { height: `${63 + 26 * rows.length}px` } : {}) }} onDragOver={(e) => {
      if (e.dataTransfer?.types.some((x) => x.startsWith('application/genesis-'))) e.preventDefault();
    }} onDrop={drop}>
      <div class="cut-ruler">{Array.from({ length: Math.min(512, Math.ceil(total / step)) }, (_, i) =>
        <small key={i} style={{ left: pct(step * i) }}>{i * step / fps}s</small>)}
        <input aria-label="Film playhead" type="range" min="0" max={total - 1} step="1" value={c.frame} onInput={(e) => c.seek(+e.currentTarget.value)} />
        {sequence.moments.filter((m) => m.frame < total).map((m) => <button key={m.frame} title={m.title} style={{ left: pct(m.frame) }} onClick={() => c.seek(m.frame)}>{m.title}</button>)}
      </div>
      {clips.map((x, i) => {
        const s = scenes.find((v) => v.id === x.scene), title = s?.shots.find((v) => v.id === x.shot)?.label ?? x.shot;
        const highlight = c.current?.clip.id === x.id;
        const hit = c.status?.clips.find((v) => v.id === x.id);
        const info = `${title} · ${x.frames + x.hold} frames${hit ? ` · ${hit.ready} of ${hit.frames} ready` : ''}`;
        const end = clips[i + 1]?.at ?? total;
        return <div key={x.id} class="cut-cell" style={{ left: pct(x.at), width: pct(end - x.at) }}>
          <button title={info} aria-label={`Clip ${i + 1} · ${title}`} aria-pressed={highlight} draggable
            onClick={(e) => c.seek(e.detail ? at(e.clientX) : x.at)}
            onDragStart={(e) => e.dataTransfer!.setData('application/genesis-clip', x.id)}>
            {s && <Still c={c} scene={s} at={(x.from + Math.floor(x.frames / 3)) / fps} shot={x.shot} />}
            <span><b>{title}</b><small>{trim?.id === x.id ? trim.frames + ' frames' : timecode(x.frames + x.hold, fps)}</small></span>
            {x.over > 0 && <i class="dissolve" style={{ width: `${100 * x.over / (end - x.at)}%` }} />}
            {hit && <i class="cut-ready" style={{ width: `${100 * hit.ready / hit.frames}%` }} />}
          </button>
          {highlight && <><i class="trim-start" title="Trim the start" onPointerDown={(e) => drag(e, x, true)} />
            <i class="trim-end" title="Trim the end" onPointerDown={(e) => drag(e, x, false)} /></>}
        </div>;
      })}
      {mixing && <SoundRows rows={rows} c={c} />}
      <i class="cut-head" style={{ left: pct(c.frame) }} />
    </div>
  </div>;
}

function Trim({ c, clip: x, index }: { c: Cutting; clip: Placed; index: number }): JSX.Element {
  const { timing, scenes, sequence } = c.film, list = timing.clips, clip = x.id, scene = scenes.find((s) => s.id === x.scene);
  const change = (e: CutEdit, focus?: string) => void c.change([e], focus);
  const edit = (values: Partial<Pick<Placed, 'shot' | 'from' | 'frames' | 'hold' | 'over'>>) => change({ op: 'update', clip, ...values });
  const offset = c.frame - x.at;
  return <fieldset class="cut-tools cut-edit" disabled={c.blocked}>
    <strong>Clip {index + 1}</strong>
    <select aria-label="Shot camera" value={x.shot} onChange={(e) => edit({ shot: e.currentTarget.value })}>
      {!scene?.shots.some((s) => s.id === x.shot) && <option disabled value={x.shot}>Missing · {x.shot}</option>}
      {scene?.shots.map((s) => <option value={s.id} key={s.id}>{s.label ?? s.id}</option>)}
    </select>
    <button onClick={() => c.camera(x)}>Edit camera</button>
    {([['from', 'In'], ['frames', 'Frames'], ['hold', 'Hold'], ['over', index ? 'Dissolve' : 'Fade in'], ['fade', 'Fade out']] as const).map(([field, label]) =>
      field === 'fade' && index !== list.length - 1 ? null :
        <label key={field}>{label} <NumberField label={label + ' in frames'} min={field === 'frames' ? 1 : 0} max={999999} int value={field === 'fade' ? sequence.fade : x[field]}
          onChange={(v) => field === 'fade' ? change({ op: 'fade', frames: v }) : edit({ [field]: v })} /></label>)}
    <span class="cut-space" />
    <button disabled={offset <= x.over || offset >= x.frames} onClick={() => change({ op: 'split', clip, offset }, 'new')}>Split</button>
    <button onClick={() => change({ op: 'duplicate', clip }, 'new')}>Duplicate clip</button>
    <button aria-label="Move earlier" disabled={!index} onClick={() => change({ op: 'move', clip, before: list[index - 1].id }, clip)}>←</button>
    <button aria-label="Move later" disabled={index === list.length - 1} onClick={() => change({ op: 'move', clip, before: list[index + 2]?.id }, clip)}>→</button>
    <button onClick={() => change({ op: 'remove', clip })}>Remove clip</button>
  </fieldset>;
}

function Details({ c, kind, close }: { c: Cutting; kind: 'mark' | 'finish'; close: () => void }): JSX.Element {
  const f = c.film, [{ frame, base }] = useState({ frame: c.frame, base: f.base }), now = f.sequence.moments.find((m) => m.frame === frame);
  const [label, set] = useState(now?.title ?? ''), [width, size] = useState(1280), [mode, look] = useState('preview'), [samples, count] = useState(48), [sound, include] = useState(true);
  const save = (e: Event) => {
    e.preventDefault();
    if (base !== f.base || c.blocked) return;
    if (kind === 'mark') void c.change([{ op: 'mark', title: label, frame }]);
    else void c.make(false, { width, mode, samples, sound });
    close();
  };
  return <Dialog title={kind === 'mark' ? 'Name a moment' : 'Export film'} onClose={close}>
    <form class="film-question" onSubmit={save}>
      {kind === 'mark' ? <label>Film frame {frame} · {timecode(frame, f.fps)}<input type="text" autofocus required maxLength={160} value={label} onInput={(e) => set(e.currentTarget.value)} /></label> :
        <><p>{f.title} · {f.timing.total} frames · {f.fps} fps · H.264</p>
          <label>Picture<select value={mode} onChange={(e) => look(e.currentTarget.value)}><option value="preview">Real-time look</option><option value="final">Path traced</option></select></label>
          <label>Width<select value={width} onChange={(e) => size(+e.currentTarget.value)}>{[640, 960, 1280, 1920, 3840].map((n) => <option key={n} value={n}>{n} pixels</option>)}</select></label>
          {mode === 'final' && <label>Samples per pixel<NumberField label="Samples per pixel" value={samples} min={1} max={65536} int onChange={count} /></label>}
          {f.lanes.some((x) => !x.mute && x.at < f.timing.total) ? <>
            <label><input type="checkbox" checked={sound} onChange={(e) => include(e.currentTarget.checked)} /> Include soundtrack</label>
            {sound && f.lanes.some((x) => !x.mute && x.at < f.timing.total && 'take' in x.source) && <p>The film will show that it uses a recording.</p>}
          </> : <p>This cut is silent.</p>}
          <p>The new film appears in Renders. Finished frames stay available for later cuts.</p></>}
      {base !== f.base && <p role="alert">This cut changed. Check it before continuing.</p>}
      <p class="actions"><button type="submit" class="main" disabled={c.blocked || base !== f.base || (kind === 'mark' && !label.trim())}>{kind === 'mark' ? 'Save moment' : 'Render film'}</button>
        {kind === 'mark' && now && <button type="button" disabled={c.blocked || base !== f.base} onClick={() => { void c.change([{ op: 'unmark', frame }]); close(); }}>Remove moment</button>}</p>
    </form>
  </Dialog>;
}
