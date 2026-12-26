import { toDiagnostics } from '@genesis/sdk';
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Permission, SettingsView } from '@genesis/agent';
import type { LiveQuality } from '@genesis/runtime';
import { choose as chooseQuality, noteOf } from '../card.ts';
import { useSession } from './parts.tsx';
import { REST_SAMPLES, startPagePref } from './prefs.ts';
import { inApp } from './welcome.tsx';
import type { Session } from './session.ts';
import { workOf } from './work.ts';
import './app-settings.css';

/** Names and explanations for a person. The host has the short names, which an agent reads when something is off. */
const MAY: readonly (readonly [Permission, string, string])[] = [
  ['look', 'See what the window shows', 'Open views, time, shot, selection, speed, and the messages you see.'],
  ['review', 'Send sound and film frames to the agent', 'Each review can send up to 10 seconds of audio and 12 frames. The agent can request more intervals.'],
  ['picture', 'Take the picture in the window', 'The picture only, never the rest of the window. You are told each time.'],
  ['show', 'Open views', 'It never closes or moves a view, and opens nothing while you type.'],
  ['measure', 'Measure the speed', 'Plays the scene for some seconds in the background. This uses the graphics card.'],
  ['change', 'Change scenes and sound', 'Also open and save them. You can take each step back.'],
  ['code', 'Write code', 'New generators, shaders and sound code. Each file is tried before it is written.'],
  ['film', 'Render films', 'A film can keep the graphics card busy for a long time.'],
  ['bring', 'Import audio and 3D models', 'Files that lie in the project folder. A film says when a recording is in it.'],
  ['record', 'Generate recordings', 'Sends a text to OpenAI through your Codex account and uses its allowance. A film says when a recording is in it.'],
];

const QUALITY: Readonly<Record<LiveQuality, string>> = { light: 'Light', balanced: 'Balanced', full: 'Full' };
/** How much of the card the window uses. The studio finds a fitting one itself, until a person chooses. */
function Quality({ s }: { s: Session }): JSX.Element {
  const [, again] = useState(0), { hand, picks } = noteOf(s);
  return <label class="setting"><span>Quality<small>{hand ? 'How large and how fine the picture in this window is. Films are not changed by it.' : picks ? 'Chosen for this computer. Films are not changed by it.' : 'The studio measures your graphics card while the window rests. Films are not changed by it.'}</small></span>
    <select value={hand ? s.quality : 'auto'} onChange={(e) => { const v = e.currentTarget.value; chooseQuality(s, v === 'auto' ? null : v as LiveQuality); again((x) => x + 1); }}>
      <option value="auto">Chosen for this computer{hand ? '' : `: ${QUALITY[s.quality]}`}</option>{Object.entries(QUALITY).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
    </select></label>;
}

function Switch(p: { on: boolean; name: string; note?: string; disabled?: boolean; set: (on: boolean) => void }): JSX.Element {
  return <label class="setting"><span>{p.name}{p.note && <small>{p.note}</small>}</span><input type="checkbox" class="switch" checked={p.on} disabled={p.disabled} onChange={(e) => { const on = e.currentTarget.checked; e.currentTarget.checked = p.on; p.set(on); }} /></label>;
}

/** Settings of the app itself. The view "Settings" is about the selected part of a scene. */
export function AppSettings({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), w = workOf(s), [host, setHost] = useState<SettingsView | null>(null), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), [start, setStart] = useState(startPagePref.get), [app, setApp] = useState(false);
  const say = (e: unknown): void => setWrong(toDiagnostics(e).map((d) => `${d.message}${d.hint ? `. ${d.hint}` : ''}`).join(' '));
  useEffect(() => {
    const ask = (): void => { s.call<SettingsView>('settings.get', {}).then((v) => { setHost(v); setWrong(''); }, say); };
    ask();
    s.call<{ name?: string }>('host.status', {}).then((r) => setApp(inApp(r.name ?? '')), () => undefined);
    return s.onHost((event, data) => { if (event === 'settings') setHost(data as SettingsView); else if (event === 'ready') ask(); });
  }, [s]);
  const choose = async (change: { agents?: Partial<Record<Permission, boolean>>; updates?: boolean; ask?: boolean }): Promise<void> => { setBusy(true); try { setHost(await s.call<SettingsView>('settings.set', change)); setWrong(''); } catch (e) { say(e); } finally { setBusy(false); } };
  const all = host && MAY.every(([p]) => host.agents[p]);
  return <div class="app-settings">
    <section aria-label="Agents"><h3>What agents may do</h3>
      {host?.problem && <p class="error" role="alert">{host.problem}</p>}
      {wrong && <p class="error" role="alert">{wrong}</p>}
      {host && MAY.map(([p, name, note]) => <Switch key={p} on={host.agents[p]} name={name} note={note} disabled={busy || (p === 'picture' && !host.agents.look)} set={(on) => void choose({ agents: { [p]: on } })} />)}
      {host && <Switch on={host.ask} name="Ask me before each recording" note="The Agent view shows the text and the length first, and you approve or refuse." disabled={busy || !host.agents.record} set={(ask) => void choose({ ask })} />}
      {host && (!all || host.problem) && <p><button disabled={busy} onClick={() => void choose({ agents: Object.fromEntries(MAY.map(([p]) => [p, true])) })}>Allow everything</button></p>}
      <p class="hint">This holds for what an agent does through the studio, in every window. An agent that you started in a terminal, with rights to your files, can still change the project folder, and these settings too.</p>
      <p class="hint">Two rules always hold: code from somebody else's project runs only after your yes, and web sites cannot reach the studio.</p>
    </section>
    <section aria-label="Agent view"><h3>While an agent works</h3>
      <Switch on={w.follow} name="Follow the agent" note="Goes to the part that it works on, when you have not touched the studio for a while." set={(on) => w.setFollow(on)} />
    </section>
    <section aria-label="Picture"><h3>Picture</h3>
      <Quality s={s} />
      <Switch on={s.refine} name="Path trace at rest" note="Traces the paths of light while nothing moves." set={(refine) => s.set({ refine })} />
      <label class="setting"><span>Stop tracing after<small>Fewer paths keep the graphics card cooler.</small></span>
        <select value={s.mostSamples} disabled={!s.refine} onChange={(e) => s.set({ mostSamples: Number(e.currentTarget.value) })}>{REST_SAMPLES.map((n) => <option key={n} value={n}>{n} paths per pixel</option>)}</select></label>
      <Switch on={s.smooth} name="Play smoothly" note="Lowers the resolution of a heavy scene while it plays." set={(smooth) => s.set({ smooth })} />
      <Switch on={s.handles} name="Handles" note="Move lights and objects in the picture." set={(handles) => s.set({ handles })} />
      <Switch on={s.guides} name="Guides" set={(guides) => s.set({ guides })} />
    </section>
    <section aria-label="Start"><h3>Start</h3>
      <Switch on={start} name="Begin with the start page" note="Otherwise a new window opens the last scene." set={(on) => { startPagePref.set(on); setStart(on); }} />
    </section>
    {app && host && <section aria-label="Updates"><h3>Updates</h3>
      <Switch on={host.updates} name="Search for updates once a day" note="Asks GitHub for a newer version. Nothing is downloaded or installed without your yes." disabled={busy} set={(updates) => void choose({ updates })} />
      <p class="hint">To search now, use the menu Help. Agents cannot change this through the studio.</p>
    </section>}
    <p class="hint">What agents may do{app ? ' and the search for updates are' : ' is'} kept in the project. The rest is kept in this browser.</p>
  </div>;
}
