import type { JSX } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import type { Lane, Track } from '@genesis/agent/mix';
import { timecode } from '@genesis/agent/sequence';
import type { Cutting } from './cut.ts';
import { trouble } from './direction.ts';
import { NumberField } from './parts.tsx';
import { Recording } from './recording.tsx';
import { useCut } from './sequence.tsx';
import type { Session } from './session.ts';
import { MusicEditor } from './music.tsx';
import { instruments } from './notes.ts';
import './mixer.css';

type Values = Partial<Pick<Lane, 'gain' | 'from' | 'at' | 'frames' | 'lead' | 'tail' | 'fadeIn' | 'fadeOut' | 'mute'>>;
const roles = { effects: 'Effects', ambience: 'Ambience', music: 'Music', voice: 'Narration', scene: 'Scene sound' };
const level = (n: number) => n <= -120 ? 'Silent' : n.toFixed(1);
function AddSound({ c, close }: { c: Cutting; close: () => void }): JSX.Element {
  const film = c.film, choices = film.scenes.filter((s) => s.score.length), [recordings, list] = useState<string[]>([]), [error, fail] = useState('');
  const [picked, choose] = useState(choices[0]?.id ?? ''), [role, purpose] = useState<Track['role']>('music'), [title, name] = useState('');
  const [at, place] = useState(c.frame), [from, seek] = useState(0), [frames, size] = useState<number>();
  const load = async () => {
    try {
      const { takes } = await c.s.call<{ takes: string[] }>('sound.takes', {});
      list(takes); if (!picked && takes.length) choose(takes[0]);
    } catch (e) { fail(trouble(e)); }
  };
  useEffect(() => { void load(); }, [c.id]);
  const source = choices.find((v) => v.id === picked), max = source ? Math.round(source.duration * film.fps) : 999999;
  const length = frames ?? Math.max(1, Math.min(film.timing.total - at, max - from));
  const add = async (e: Event) => {
    e.preventDefault();
    const before = film.mix.tracks.length;
    await c.ears.change({ op: 'add', role, title: title.trim() || roles[role], at, from, frames: length,
      ...(source ? { scene: source.id } : { take: picked }) });
    if (c.live && c.film.mix.tracks.length > before) close();
  };
  return <form class="add-sound" onSubmit={(e) => void add(e)}>
    <div class="mix-actions"><strong>Place on the film</strong><button type="button" onClick={close}>Cancel</button></div>
    <label>Source<select aria-label="Sound source" value={picked} onChange={(e) => { choose(e.currentTarget.value); size(undefined); seek(0); }}>
      {!picked && <option value="">Choose a source</option>}
      {choices.map((s) => <option key={s.id} value={s.id}>{s.title} · score</option>)}
      {recordings.map((s) => <option key={s} value={s}>{s.startsWith('import-') ? 'Imported' : 'Generated'} · {s}</option>)}
    </select></label>
    <label>Use as<select aria-label="Track role" value={role} onChange={(e) => purpose(e.currentTarget.value as Track['role'])}>
      {(['music', 'ambience', 'effects', 'voice'] as const).map((k) => <option value={k} key={k}>{roles[k]}</option>)}
    </select></label>
    <label>Name<input type="text" maxLength={120} placeholder={roles[role]} value={title} onInput={(e) => name(e.currentTarget.value)} /></label>
    <div class="mix-fields">
      <label>Film start<NumberField label="New sound film start" int value={at} min={0} max={film.timing.total - 1} onChange={place} /></label>
      <label>Source in<NumberField label="New sound source frame" int value={from} min={0} max={max - 1} onChange={seek} /></label>
      <label>Frames<NumberField label="New sound length" int value={length} min={1} max={999999} onChange={size} /></label>
      <button type="button" onClick={() => place(c.frame)}>At playhead</button>
    </div>
    <button class="main" type="submit" disabled={c.blocked || !picked}>Place track</button>
    {error && <p class="error">{error}</p>}
    <small>Track timing stays with the film when the shots move. The mix ends with the film.</small>
    <Recording session={c.s} onAdded={(take) => { list([take, ...recordings]); choose(take); size(undefined); seek(0); }} />
  </form>;
}

function Envelope({ c, t }: { c: Cutting; t: Lane }): JSX.Element {
  const [gain, set] = useState(-6), frame = c.frame - t.at;
  const write = (points: Lane['points']) => void c.ears.change({ op: 'set', track: t.id, points });
  const put = () => write([...t.points.filter((k) => k.frame !== frame), { frame, db: gain }].sort((a, b) => a.frame - b.frame));
  return <details class="mix-curve">
    <summary>Level keys · {t.points.length}</summary>
    <small>Extra dB at each key. The level changes gradually between keys.</small>
    <div class="mix-actions">
      <NumberField label="Level key in dB" value={gain} min={-80} max={18} onChange={set} />
      <button disabled={frame < 0 || frame >= t.frames} onClick={put}>Set at {timecode(c.frame, c.film.fps)}</button>
    </div>
    {t.points.map((k) => <div key={k.frame} class="mix-actions">
      <button onClick={() => { c.seek(t.at + k.frame, false); set(k.db); }}>{timecode(t.at + k.frame, c.film.fps)} · {k.db} dB</button>
      <button onClick={() => write(t.points.filter((x) => x !== k))}>Remove key</button>
    </div>)}
  </details>;
}
function Channel({ c, t, edit }: { c: Cutting; t: Lane; edit?: () => void }): JSX.Element {
  const { ears, film } = c, linked = t.role === 'scene', { source } = t;
  const change = (values: Values) => void ears.change(linked ? { op: 'link', clip: t.id, ...values } : { op: 'set', track: t.id, ...values });
  const field = (value: keyof Omit<Values, 'mute'>, label: string) => <label>{label}
    <NumberField label={'Track ' + label.toLowerCase()} int={value !== 'gain'} min={value === 'gain' ? -80 : value === 'frames' ? 1 : 0}
      max={value === 'gain' ? 18 : value === 'at' ? film.timing.total - 1 : 999999} value={t[value]} onChange={(v) => change({ [value]: v })} /></label>;
  return <fieldset disabled={c.blocked} class="mix-channel">
    <select aria-label="Sound track" value={t.id} onChange={(e) => { ears.selected = e.currentTarget.value; c.tick(); }}>
      {film.lanes.map((v) => <option key={v.id} value={v.id}>{v.mute ? 'Muted · ' : ''}{v.title} · {timecode(v.at, film.fps)}</option>)}
    </select>
    <small>{roles[t.role]} · {'scene' in source ? 'Procedural' : 'music' in source ? instruments[source.music.instrument] : source.kind + ' audio'} · {t.frames} frames</small>
    {'music' in source && edit && <button class="edit-score" disabled={ears.busy} onClick={edit}>Edit notes · {source.music.notes.length}</button>}
    {t.at >= film.timing.total && <p class="error">This track starts after the film.</p>}
    <div class="mix-actions">
      {field('gain', 'Gain dB')}
      <button aria-pressed={t.mute} onClick={() => change({ mute: !t.mute })}>{t.mute ? 'Unmute' : 'Mute'}</button>
      <button disabled={ears.busy} title="Hear this track alone. Does not affect export." onClick={() => void ears.draw(true, t.id)}>Solo</button>
    </div>
    <div class="mix-fields">
      {linked ? <>{field('lead', 'Lead')}{field('tail', 'Tail')}</> : <>{field('at', 'Film start')}{field('from', 'Source in')}{field('frames', 'Frames')}
        <button onClick={() => change({ at: c.frame })}>At playhead</button></>}
      {field('fadeIn', 'Fade in')}{field('fadeOut', 'Fade out')}
    </div>
    {linked ? <><small>This follows the picture. Lead starts it earlier. Tail carries it across the cut. Times are in frames.</small>
      <button onClick={() => void ears.change({ op: 'link', clip: t.id, reset: true })}>Reset to shot</button></> :
      <><Envelope c={c} t={t} /><button onClick={() => void ears.change({ op: 'remove', track: t.id })}>Remove track</button></>}
  </fieldset>;
}

export function Mixer({ session }: { session: Session }): JSX.Element {
  const c = useCut(session), { ears } = c, shown = session.views.shown.has('mixer');
  const [adding, add] = useState(false);
  const [writing, write] = useState<{ film: string; track?: Track }>();
  useEffect(() => { add(false); write(undefined); }, [c.id]);
  useEffect(() => {
    if (!shown) return;
    if (c.live && c.film.lanes.length && !ears.last && !c.blocked && !c.film.problems.length) void ears.draw(false);
    return () => { ears.pause(); ears.cancel(); };
  }, [c, shown]);
  const opened = writing?.film === c.id, held = c.d.drafts.get(c.id);
  if (!c.live || (!c.film.timing.total && !opened)) return <div class="mixer"><b>Start a soundtrack</b><p>{held ? 'Add a shot to return to the music draft kept in this window.' : 'Add a shot to a film to work with sound.'}</p><button onClick={() => session.views.show('production')}>Films</button></div>;
  const { film } = c, { last, prior, track, active } = ears, dirty = last && last.base !== film.content;
  const error = ears.error || c.d.error;
  return <div class="mixer" aria-label="Film mixer">
    <div class="mix-actions">
      <b>Soundtrack</b>
      <label>Master dB <NumberField label="Master gain in dB" value={film.mix.master} min={-80} max={18} onChange={(gain) => void ears.change({ op: 'master', gain })} /></label>
    </div>
    <div class="mix-actions">
      {ears.busy ? <button class="main" onClick={() => ears.cancel()}>Stop mixing</button> :
        <button class="main" disabled={!active && (c.blocked || !film.lanes.length)} onClick={() => active ? ears.pause() : void ears.draw(true)}>{active ? 'Pause mix' : !last || dirty || last.solo ? 'Mix and listen' : 'Listen'}</button>}
      <button disabled={ears.busy || c.blocked || !film.lanes.length} title="Save the full 24-bit soundtrack in Renders, under sound/mixes" onClick={() => void ears.draw(false, undefined, true)}>Save WAV</button>
      {!adding && <button onClick={() => add(true)}>+ Track</button>}
      {!adding && !held && <button disabled={ears.busy || c.blocked} onClick={() => write({ film: c.id })}>Write music</button>}
    </div>
    {held && !opened && <div>
      <button onClick={() => write({ film: c.id, track: held.track })}>Resume music draft</button>
      <small> {held.draft.title || 'Untitled'} · Kept in this window until you close it.</small>
    </div>}
    {opened && <MusicEditor c={c} track={writing.track} close={() => write(undefined)} />}
    {ears.busy && <small role="status">Rendering the saved sounds…</small>}
    {last && <section class="mix-readout">
      <div class="mix-actions">
        {prior && <button aria-pressed={active === prior} title={prior.title} onClick={() => ears.hear(prior)}>A · Earlier</button>}
        {prior && <button aria-pressed={active === last} title={last.title} onClick={() => ears.hear(last)}>B · Latest</button>}
        {dirty && <small>Mix again after edits</small>}
      </div>
      <Readout c={c} />
    </section>}
    {ears.saved && last && <p role="status">Saved in sound/mixes. <a href={last.address} download={film.title + '.wav'}>Save a copy</a></p>}
    {error && <p role="alert" class="error">{error}</p>}
    {adding ? <AddSound c={c} close={() => add(false)} /> : track ? <Channel key={track.id} c={c} t={track}
      edit={held ? undefined : () => write({ film: c.id, track: film.mix.tracks.find((v) => v.id === track.id) })} /> :
      <p>Write music for the film. Or use + Track to place a scene score or a recording at the playhead.</p>}
  </div>;
}
function Readout({ c }: { c: Cutting }): JSX.Element {
  const r = c.ears.active ?? c.ears.last!;
  return <>
    <div class="mix-level"><b>{r.title}</b><span>{level(r.loudness)} LUFS · {level(r.peak)} dBFS</span></div>
    {r.recording && <small>{r.recording}</small>}
    {r.attenuation > 0 && <small>Lowered by {r.attenuation} dB for headroom.{r.clipped > 0 && ` ${r.clipped} samples would clip.`}</small>}
    {r.warnings.map((w, i) => <small key={i}>{w}</small>)}
  </>;
}
