import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { RenderJob } from '@genesis/agent';
import { Dialog, NumberField } from './parts.tsx';
import { size } from './renders-text.ts';
import { showRender } from './renders.tsx';
import { trouble } from './direction.ts';
import type { Cutting } from './cut.ts';

type Options = Omit<NonNullable<RenderJob['sequence']>, 'base' | 'id' | 'take' | 'sound' | 'height'>;
const formats = {
  h264: 'H.264 · MP4', h265: 'H.265 · MP4', vp9: 'VP9 · WebM', prores: 'ProRes HQ · MOV', ffv1: 'FFV1 · MKV',
};
const picture: Options = { width: 1920, samples: 96, mode: 'final', bounces: 7, denoise: 2.5, codec: 'h264', depth: 8 };
const presets: Record<string, Options> = {
  'Quick review': { ...picture, width: 640, mode: 'preview', samples: 48 },
  'Screening copy': { ...picture, width: 1280, samples: 32 },
  'Finished film': picture,
  'Editing master': { ...picture, depth: 16, codec: 'prores' },
  'Lossless archive': { ...picture, depth: 16, codec: 'ffv1' },
};
interface Plan {
  width: number; height: number; total: number; ready: number;
  storage: { cache: number; output: number; reserve: number; free: number; fits: boolean };
}
type Props = { c: Cutting; close: () => void };
/** A plan is for precisely these settings. Submit the same saved cut to the host. */
export function Delivery({ c, close }: Props): JSX.Element {
  const { s, film } = c;
  const [base] = useState(film.base), [preset, choose] = useState('Quick review');
  const [opts, set] = useState<Options>(presets[preset]);
  const [sound, include] = useState(true), [busy, wait] = useState(false), [error, say] = useState('');
  const [checked, show] = useState<{ key: string; plan: Plan }>();
  const audible = film.lanes.filter((x) => !x.mute && x.at < film.timing.total);
  const input = { id: c.id, base, ...opts, sound: !!audible.length && sound };
  const key = JSON.stringify(input), plan = checked?.key === key ? checked.plan : undefined;
  const ready = base === film.base && !c.blocked;
  useEffect(() => {
    say('');
    if (!ready) return;
    let active = true;
    const t = setTimeout(() => {
      void s.call<Plan>('sequence.plan', input).then(
        (plan) => { if (active) show({ key, plan }); },
        (e: unknown) => { if (active) say(trouble(e)); },
      );
    }, 140);
    return () => { active = false; clearTimeout(t); };
  }, [s, key, ready]);
  const change = (patch: Partial<Options>) => { choose('Custom'); set({ ...opts, ...patch }); };
  const submit = async () => {
    if (!ready || busy || !plan?.storage.fits) return;
    wait(true); say('');
    try {
      await s.call('sequence.render', input);
      showRender(s); close();
    } catch (e) { wait(false); say(trouble(e)); }
  };
  return <Dialog title="Export film" onClose={close}>
    <form class="film-question delivery" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p><b>{film.title}</b> · {film.timing.total} frames · {film.fps} fps</p>
      <fieldset disabled={busy}>
        <label>Preset<select value={preset} onChange={(e) => {
          const name = e.currentTarget.value; choose(name); if (presets[name]) set(presets[name]);
        }}>{Object.keys(presets).map((name) => <option key={name}>{name}</option>)}<option>Custom</option></select></label>
        <label>Format<select value={opts.codec} onChange={(e) => {
          const codec = e.currentTarget.value as Options['codec'];
          change({ codec });
        }}>{Object.entries(formats).map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
        <label>Picture<select value={opts.mode} onChange={(e) => change({ mode: e.currentTarget.value as Options['mode'] })}>
          <option value="preview">Real-time look</option><option value="final">Path traced</option>
        </select></label>
        <label>Width<select value={opts.width} onChange={(e) => change({ width: +e.currentTarget.value })}>
          {[480, 640, 896, 960, 1280, 1536, 1920, 2560, 3840].map((n) => <option key={n} value={n}>{n} pixels</option>)}
        </select></label>
        <label>Source frames<select value={opts.depth} onChange={(e) => change({ depth: e.currentTarget.value === '16' ? 16 : 8 })}>
          <option value="8">8 bit</option><option value="16">16 bit</option>
        </select></label>
        {opts.mode === 'final' && <>
          <label>Samples per pixel<NumberField label="Samples per pixel" value={opts.samples} min={1} max={65536} int onChange={(samples) => change({ samples })} /></label>
          <label>Light bounces<NumberField label="Light bounces" value={opts.bounces} min={1} max={32} int onChange={(bounces) => change({ bounces })} /></label>
          <label>Noise reduction<NumberField label="Noise reduction" value={opts.denoise} min={0} max={4} onChange={(denoise) => change({ denoise })} /></label>
        </>}
      </fieldset>
      <p>{opts.codec === 'ffv1' ? 'RGB · lossless' : 'Rec. 709 · SDR'} · {opts.depth}-bit source frames
        {input.sound && (' · ' + (opts.codec === 'vp9' ? 'Opus' : ['ffv1', 'prores'].includes(opts.codec) ? '24-bit PCM' : 'AAC') + ' stereo')}</p>
      {audible.length ? <label class="deliver-audio"><input type="checkbox" checked={sound} disabled={busy} onChange={(e) => include(e.currentTarget.checked)} />Include soundtrack</label> : <p>This cut is silent.</p>}
      {input.sound && audible.some((x) => 'take' in x.source) && <p>The film will show that it uses a recording.</p>}
      {!ready ? <p role="alert">This cut changed. Check it before continuing.</p> : error ? <p role="alert">{error}</p> :
        plan ? <div class="delivery-plan" role="status">
          <b>{plan.width} × {plan.height}</b> · {plan.ready} of {plan.total} source frames cached
          <p>Allow about {size(plan.storage.cache + plan.storage.output)} for new frames, sound and the film. {size(plan.storage.free)} free.</p>
          {plan.ready > 0 && <p>Studio checks the cached pictures before using them.</p>}
          {!plan.storage.fits && <p role="alert">Leave {size(plan.storage.reserve)} free. Choose a smaller size or make space.</p>}
        </div> : <p role="status">Checking finished frames and disk space…</p>}
      <p class="actions"><button type="submit" class="main" disabled={!ready || busy || !plan?.storage.fits}>{busy ? 'Adding…' : 'Add to queue'}</button>
        <small>Follow or pause in Renders.</small></p>
    </form>
  </Dialog>;
}
