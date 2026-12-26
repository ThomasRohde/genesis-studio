import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentAt, timecode, type Timeline } from '@genesis/agent/sequence';
import type { Comparison } from '@genesis/agent/alternatives';
import type { ProductionView, Review } from '@genesis/agent/production';
import type { SceneDocument } from '@genesis/sdk';
import { cutting, thumbnail } from './cut.ts';
import { trouble, type Direction } from './direction.ts';
import { Dialog } from './parts.tsx';
import { ReviewClock } from './review-clock.ts';
import './review.css';

type Thread = Review['threads'][number];
type Area = NonNullable<Thread['anchor']['area']>;
type Start = NonNullable<Direction['reviewing']>;
type View = { key: string; title: string; timing: Timeline; scenes: Comparison['scenes'] };
const author = (by: string) => by === 'person' ? 'You' : by === 'agent' ? 'Agent' : 'Imported';
const shotAt = (v: View, frame: number) => currentAt(v.timing, Math.min(v.timing.total - 1, frame));
const sceneAt = (v: View, frame: number) => v.scenes.find((s) => s.id === shotAt(v, frame)?.clip.scene)?.document ?? v.scenes[0]?.document;

function Picture({ v, clock, body, area, mark, active }: {
  v: View; clock: ReviewClock; body: string; area?: Area | undefined; mark?: ((a: Area) => void) | undefined; active: boolean;
}): JSX.Element {
  const box = useRef<HTMLCanvasElement>(null), [warn, say] = useState('');
  const doc = sceneAt(v, clock.frame), hit = shotAt(v, clock.frame);
  const shot = hit?.clip.shot ?? doc?.shots[0]?.id, t = (hit?.frame ?? 0) / clock.fps;
  const [a, b] = v.scenes[0]?.document.aspect ?? [16, 9], w = 624, h = Math.round(w * b / a);
  const [shown, show] = useState('');
  const frameKey = [body, v.key, doc?.name, shot, t].join('/');
  const url = clock.urls.get(v.key), [drag, paint] = useState<Area | null>(null);
  useEffect(() => {
    if (!doc || !shot || url) return;
    let live = true;
    const canvas = box.current!; say('');
    const start = setTimeout(() => {
      const scene = { document: doc, picture: 'review:' + body + ':' + v.key + ':' + doc.name, name: doc.name };
      void thumbnail(clock.session, scene, shot, t, w, h, () => live).then((pixels) => {
        if (live) { canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), w, h), 0, 0); show(frameKey); say(''); }
      }, (e: unknown) => { if (live) say(trouble(e)); });
    }, 75);
    return () => { live = false; clearTimeout(start); };
  }, [body, doc, shot, t, w, h, url, v.key]);
  const start = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (!mark || e.button !== 0 || !hit || (!url && frameKey !== shown)) return;
    clock.pause(); clock.tick();
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const xy = (p: { clientX: number; clientY: number }) => [Math.max(0, Math.min(1, (p.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (p.clientY - r.top) / r.height))];
    const [x, y] = xy(e);
    const region = (p: PointerEvent): Area => {
      const [x2, y2] = xy(p);
      if (Math.abs(x - x2) < .008 && Math.abs(y - y2) < .008) return { x: Math.max(0, Math.min(.95, x - .025)), y: Math.max(0, Math.min(.92, y - .04)), w: .05, h: .08 };
      return { x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x - x2), h: Math.abs(y - y2) };
    };
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (p) => paint(region(p));
    el.onpointerup = (p) => mark(region(p));
    el.onlostpointercapture = () => { paint(null); el.onpointermove = el.onpointerup = el.onlostpointercapture = null; };
  };
  const rect = drag ?? area;
  return <article class={active ? 'review-frame current' : 'review-frame'}>
    <div class="review-bar"><b>{v.title}</b>{url && <button aria-pressed={clock.audio === v.key} onClick={() => clock.listen(v.key)}>{clock.audio === v.key ? 'Sound on' : 'Listen'}</button>}</div>
    <div class="review-surface">
      <div class={mark ? 'review-image pencil' : 'review-image'} style={{ aspectRatio: `${w} / ${h}`, maxWidth: `${Math.round(34 * w / h)}vh` }} onPointerDown={start}>
        {url ? <video playsinline preload="auto" muted={clock.audio !== v.key} ref={(el) => clock.bind(v.key, el)} src={url} onLoadedMetadata={(e) => clock.align(e.currentTarget)} onError={() => { clock.error = 'The preview is no longer available. Close the comparison and make it again.'; clock.tick(); }} />
          : <canvas ref={box} width={w} height={h} role="img" aria-label={v.title + ' · ' + (shot ?? 'Scene')} />}
        {!url && frameKey !== shown && <span class="review-loading">{warn ? 'Frame unavailable' : 'Drawing frame…'}</span>}
        {rect && <span class="review-mark" style={{ left: rect.x * 100 + '%', top: rect.y * 100 + '%', width: rect.w * 100 + '%', height: rect.h * 100 + '%' }} />}
      </div>
    </div>
    <small>{warn || `${doc?.title ?? ''} · ${doc?.shots.find((s) => s.id === shot)?.label ?? shot ?? ''} · ${hit ? timecode(hit.frame, clock.fps) : 'First shot'}${hit && clock.frame >= v.timing.total ? ' · End' : ''}`}</small>
  </article>;
}

function Replies({ thread: t, d, text, say }: { thread: Thread; d: Direction; text: string; say: (s: string) => void }): JSX.Element {
  return <div class="review-posts">
    {t.posts.map((p, i) => <p key={i}><small>{author(p.by)} · {new Date(p.at).toLocaleString()}</small>{p.text}</p>)}
    <div class="review-bar">
      {!t.closed && <><input aria-label="Reply" disabled={!!d.busy} value={text} placeholder="Write a reply" maxLength={1800} onInput={(e) => say(e.currentTarget.value)} />
        <button disabled={!!d.busy || !text.trim()} onClick={async () => { if (await d.modify('production.note', { note: { op: 'reply', thread: t.id, text } })) say(''); }}>Reply</button></>}
      <button disabled={!!d.busy} onClick={() => void d.modify('production.decide', { decision: { op: t.closed ? 'reopen' : 'resolve', thread: t.id } })}>{t.closed ? 'Reopen' : 'Resolve'}</button>
    </div>
  </div>;
}

export function ReviewRoom({ d, f, start, close }: { d: Direction; f: ProductionView; start: Start; close: () => void }): JSX.Element {
  const [, update] = useState(0);
  const [clock] = useState(() => new ReviewClock(d.s, start.at, f.fps, () => update((n) => n + 1)));
  const [comments, talk] = useState(start.note), [selected, select] = useState<string[]>(() => start.take ? [start.take] :
    f.takes.filter((t) => !f.review.declined.includes(t.id)).sort((a, b) => Number(!!a.automatic) - Number(!!b.automatic)).slice(0, 3).map((t) => t.id));
  const [before, showBefore] = useState(selected.length < 3);
  const [comparisons, compare] = useState<Comparison[]>([]), [current, original] = useState<Comparison['scenes']>([]);
  const [error, fail] = useState(''), [pending, wait] = useState(false), [why, explain] = useState('');
  const [picks, choose] = useState<Record<string, string>>({}), [thread, focus] = useState('');
  const [target, point] = useState(start.take ?? ''), [draft, write] = useState(''), [node, object] = useState('');
  const [area, draw] = useState<Area>(), [pinnedAt, pin] = useState(start.at);
  const [drafts, reply] = useState<Record<string, string>>({});
  const [savedContent, reset] = useState(f.content);
  const visible = selected.filter((key) => f.takes.some((t) => t.id === key));
  const keys = visible.join('/');
  useEffect(() => () => clock.cancel(), [clock]);
  useEffect(() => {
    let live = true;
    if (f.content !== savedContent) {
      clock.cancel(); clock.urls.clear(); reset(f.content); choose({}); draw(undefined); object('');
    }
    const load = async () => {
      wait(true); fail('');
      try {
        const [now, rest] = await Promise.all([
          Promise.all(f.scenes.map(async (s) => ({ id: s.id, document: (await d.s.call<{ document: SceneDocument }>('project.read', { name: s.name })).document }))),
          visible.length ? d.s.call<Comparison[]>('production.compare', { id: f.id, base: f.base, takes: visible }) : Promise.resolve([]),
        ]);
        if (live) { original(now); compare(rest); }
      } catch (e) { if (live) fail(trouble(e)); }
      finally { if (live) wait(false); }
    };
    void load();
    return () => { live = false; };
  }, [f.base, keys]);

  const working: View = { key: '', title: 'Current cut', timing: f.timing, scenes: current };
  const views: View[] = [working, ...comparisons.map((t) => ({ key: t.info.id, title: t.info.title, scenes: t.scenes, timing: t.timing }))];
  const tapped = views.find((v) => v.key === target) ?? working;
  const screens = comments ? [tapped] : !before && views.length > 1 ? views.slice(1) : views;
  const doc = sceneAt(tapped, clock.frame), hit = shotAt(tapped, clock.frame);
  const tracks = screens.map((v) => v.key);
  const loaded = screens.every((v) => clock.urls.has(v.key));
  const movable = screens.every((v) => v.timing.total > 0);
  const finding = comments && target && tapped.key !== target;
  const stopped = !!clock.busy || !!d.busy || pending || f.content !== savedContent || !!finding;
  clock.length = Math.max(1, ...screens.map((v) => v.timing.total));
  if (!finding && clock.frame >= clock.length) clock.frame = clock.length - 1;
  if (!tracks.includes(clock.audio)) clock.audio = tracks[0];
  const move = (at: number) => {
    focus(''); object(''); draw(undefined); clock.seek(at); pin(clock.frame);
  };
  const show = (ids: string[]) => { clock.cancel(); select(ids); focus(''); choose({}); };
  const noteAt = (t: ProductionView['comments'][number]) => {
    const { anchor: a } = t;
    clock.cancel();
    if (a.take && !visible.includes(a.take)) show([a.take]);
    focus(t.id); point(a.take ?? ''); draw(t.now !== null && !t.changed ? a.area : undefined); object(t.changed ? '' : a.node ?? '');
    if (t.now !== null) { clock.length = Math.max(clock.length, t.now + 1); clock.seek(t.now); pin(t.now); }
  };
  const choices = Object.entries(picks).map(([key, take]) => ({ key, take })).filter((p) => visible.includes(p.take) && !f.review.declined.includes(p.take));
  const submit = async () => {
    clock.pause();
    const reason = why.trim() || 'Keep changes from ' + f.takes.filter((t) => choices.some((c) => c.take === t.id)).map((t) => t.title).join(', ');
    if (await d.modify('production.adopt', { picks: choices, why: reason })) {
      close(); d.s.tell({ text: 'Selected changes kept. Undo film edit restores the earlier cut.' });
    }
  };
  const writeHere = async () => {
    clock.pause();
    const note = { op: 'comment', text: draft, frame: clock.frame, node: node || undefined, take: tapped.key || undefined,
      area: pinnedAt === clock.frame ? area : undefined };
    if (await d.modify('production.note', { note })) {
      write('');
      const first = d.film?.comments[0];
      if (first) noteAt(first);
    }
  };
  const tabs = (mode: boolean) => {
    if (mode === comments) return;
    clock.cancel(); talk(mode); focus(''); draw(undefined); object('');
    if (mode && !visible.includes(target)) point('');
  };
  const ready = !stopped && choices.length && !error && !d.pending;
  return <Dialog title={f.title + ' · Review'} onClose={close}>
    <div class="review-room">
      <div class="review-bar review-switch">
        <button aria-pressed={!comments} onClick={() => tabs(false)}>Compare takes</button>
        <button aria-pressed={comments} onClick={() => tabs(true)}>Comments · {f.comments.length}</button>
        <span class="cut-space" />
        {!comments && <label><input type="checkbox" checked={before} onChange={() => { clock.cancel(); showBefore(!before); }} />Include current cut</label>}
        {comments && <select aria-label="Comment on" value={target} onChange={(e) => {
          const key = e.currentTarget.value;
          if (key && !visible.includes(key)) show([key]);
          clock.cancel(); point(key); focus(''); draw(undefined); object('');
        }}><option value="">Current cut</option>{f.takes.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
      </div>
      {!comments && <div class="review-slots" aria-label="Versions to compare">
        {[0, 1, 2].map((k) => <select key={k} value={visible[k] ?? ''} aria-label={`Take ${k + 1}`} disabled={stopped} onChange={(e) => {
          const next = [...visible]; next[k] = e.currentTarget.value; show(next.filter(Boolean));
        }}>
          <option value="">{k > 0 ? 'Add another take' : 'Choose a take'}</option>
          {f.takes.map((t) => <option key={t.id} value={t.id} disabled={visible[k] !== t.id && visible.includes(t.id)}>{t.title}{f.review.declined.includes(t.id) ? ' · Set aside' : ''}</option>)}
        </select>)}
      </div>}
      <div class="review-screens" style={{ '--columns': screens.length }}>
        {screens.map((v) => <Picture key={v.key} v={v} clock={clock} body={f.content}
          area={comments && pinnedAt === clock.frame && !f.comments.find((t) => t.id === thread)?.changed ? area : undefined} active={clock.audio === v.key}
          mark={comments && !thread ? (a) => { draw(a); pin(clock.frame); } : undefined} />)}
      </div>
      <div class="review-bar review-travel">
        {clock.busy ? <button onClick={() => { clock.cancel(); clock.tick(); }}>Stop previews</button> :
          loaded ? <button class="main" onClick={() => void clock.toggle()}>{clock.playing ? 'Pause' : screens.length === 1 ? 'Play' : 'Play together'}</button> :
          <button class="main" disabled={!movable || stopped || !!error} onClick={() => void clock.draw(f, tracks)}>Make {screens.length === 1 ? 'preview' : 'previews'}</button>}
        <button aria-label="Previous review frame" onClick={() => move(clock.frame - 1)}>−1</button>
        <time>{timecode(clock.frame, f.fps)}</time>
        <button aria-label="Next review frame" onClick={() => move(clock.frame + 1)}>+1</button>
        <input aria-label="Comparison frame" type="range" min="0" max={clock.length - 1} step="1" value={clock.frame} onInput={(e) => move(+e.currentTarget.value)} />
        {!comments && <button onClick={() => { cutting(d.s).seek(clock.frame); close(); }}>Go to cut</button>}
      </div>
      <small role="status">{clock.busy || (pending ? 'Reading the takes…' : loaded ? 'Play together and switch sound with Listen.' :
        movable ? 'Source frames · Make previews to see transitions and hear the sound. Each preview goes to Renders.' : 'Add shots to the sequence for a moving comparison.')}</small>
      {(error || d.error || clock.error) && <p class="error" role="alert">{error || d.error || clock.error} <button onClick={() => { clock.error = ''; void d.refresh(f.id); }}>Refresh</button></p>}
      {comments ? <div class="review-notes">
        <div>
          <div class="review-bar"><b>Comment on this frame</b>
            {thread && <button onClick={() => { focus(''); draw(undefined); }}>New comment</button>}</div>
          <p>{thread ? 'Open a new comment to mark another detail.' : 'Drag on the picture to mark an area, or choose an object.'}</p>
          <div class="review-bar">
            <select aria-label="Object in the scene" disabled={!!thread || !hit} value={node} onChange={(e) => object(e.currentTarget.value)}>
              <option value="">Whole shot</option>
              {doc?.nodes.map((n) => <option key={n.id} value={n.id}>{n.label ?? n.id}</option>)}
            </select>
            {area && !thread && <button onClick={() => draw(undefined)}>Clear area</button>}
          </div>
          <textarea placeholder="What should change here?" aria-label="Frame comment" value={draft} maxLength={1800} disabled={!!thread || !hit} onFocus={() => { clock.pause(); clock.tick(); }} onInput={(e) => write(e.currentTarget.value)} />
          <button class="main" disabled={!!thread || !draft.trim() || !hit || stopped || clock.playing || clock.frame >= tapped.timing.total} onClick={() => void writeHere()}>Add comment</button>
        </div>
        <div aria-label="Review discussions">
          {!f.comments.length && <p>No comments yet. A note stays with this film when you close Studio.</p>}
          {f.comments.map((t) => {
            const a = t.anchor, about = a.take ? f.takes.find((v) => v.id === a.take)?.title ?? 'Earlier take' : 'Cut';
            return <div key={t.id} class="discussion">
              <button aria-expanded={thread === t.id} onClick={() => thread === t.id ? (focus(''), draw(undefined)) : noteAt(t)}>
                <small>{t.closed ? 'Resolved · ' : ''}{about} · {t.now === null ? 'Out of cut' : timecode(t.now, f.fps)} · {a.shot}{a.node ? ' · ' + a.node : ''}{a.area ? ' · Area' : ''}{t.changed ? ' · Picture changed since this comment' : ''}</small>
                <span>{t.posts[0].text}</span>
              </button>
              {thread === t.id && <Replies thread={t} d={d} text={drafts[t.id] ?? ''} say={(s) => reply((prev) => ({ ...prev, [t.id]: s }))} />}
            </div>;
          })}
        </div>
      </div> : <>
        {!comparisons.length && !pending && <p>Choose takes above. Keep a take in Production to save a version before trying another direction.</p>}
        <div class="review-choices" style={{ '--columns': comparisons.length }}>
          {comparisons.map(({ info: t, changes }) => {
            const declined = f.review.declined.includes(t.id);
            return <article key={t.id}>
              <div class="review-bar"><b>{t.title}</b><button disabled={stopped} onClick={async () => {
                if (await d.modify('production.decide', { decision: { op: declined ? 'restore' : 'decline', take: t.id } }))
                  choose(Object.fromEntries(Object.entries(picks).filter(([, key]) => key !== t.id)));
              }}>{declined ? 'Restore' : 'Set aside'}</button></div>
              <p>{t.note || 'Saved take'}</p>
              <small>{author(t.by ?? 'person')} · {new Date(t.at).toLocaleString()}</small>
              {!changes.length && <p>No differing settings in the scenes shared with this cut.</p>}
              {changes.length > 1 && <button class="link" disabled={declined || stopped} onClick={() => choose({ ...picks, ...Object.fromEntries(changes.map((o) => [o.key, t.id])) })}>Choose all changes here</button>}
              {changes.map((o) => <label key={o.key}>
                <input type="checkbox" checked={picks[o.key] === t.id} disabled={stopped || declined} aria-label={t.title + ' · ' + o.group + ' · ' + o.label} onChange={(e) => {
                  const next = { ...picks };
                  if (e.currentTarget.checked) next[o.key] = t.id; else delete next[o.key]; choose(next);
                }} />
                <span>{o.label}<small>{o.group} · {o.detail}</small></span>
              </label>)}
            </article>;
          })}
        </div>
        <div class="review-bar review-saving">
          <button disabled={!choices.length} onClick={() => choose({})}>Clear selection</button>
          <input value={why} onInput={(e) => explain(e.currentTarget.value)} aria-label="Reason for the decision" maxLength={1800} placeholder="Why keep these changes?" />
          <button class="main" disabled={!ready} onClick={() => void submit()}>Keep selected · {choices.length}</button>
        </div>
        <small>Choose one take per setting. The others stay available. Undo film edit returns to the earlier cut.</small>
      </>}
    </div>
  </Dialog>;
}
