import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { GetAgents, noAgent } from './agent-help.tsx';
import { AgentChoice, chosenProgram, giveTask, takesTasks, useDesk } from './agent-start.tsx';
import { IDEAS, ideasFrom, type Idea } from './ideas.ts';
import type { ParamValue } from '@genesis/sdk';
import type { Session } from './session.ts';
import { showingOf, wordsFor } from './showing.ts';
import { AddPictures } from './showing.tsx';
import { adding } from './wiring.ts';
import { workOf } from './work.ts';
import './ask.css';

const WORDS = 'genesis.ask.words', AT = 'genesis.ask.idea', SHOWN = 4;
/** Other ideas each time that the studio opens, but the same ones while it stays open. */
function firstIdea(): number {
  const now = Number(sessionStorage.getItem(AT) ?? NaN);
  if (Number.isInteger(now)) return now;
  const next = (Number(localStorage.getItem(AT) ?? -SHOWN) + SHOWN) % IDEAS.length || 0;
  localStorage.setItem(AT, String(next)); sessionStorage.setItem(AT, String(next));
  return next;
}

/**
 * One field for what a person wants to make, and ideas that fill the field for a person to revise before sending.
 * `scene` says whether the agent begins on a new stage or in the open scene. `leave` asks about work that is not saved.
 */
export function Ask({ session: s, scene, leave, onStart, large }: { session: Session; scene: 'new' | 'open'; leave: (then: () => void) => void; onStart: () => void; large?: boolean }): JSX.Element {
  const [words, write] = useState(() => sessionStorage.getItem(WORDS) ?? ''), [at, setAt] = useState(firstIdea), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(''), field = useRef<HTMLTextAreaElement>(null);
  useDesk(s);
  const w = workOf(s), { round } = w, chosen = chosenProgram(s), none = noAgent(s) && !(w.view?.listening);
  const setWords = (x: string): void => { write(x); sessionStorage.setItem(WORDS, x); };
  const [offer, ask] = useState<Idea | null>(null);
  const suggest = (idea: Idea): void => {
    if (words.trim() && !IDEAS.some((x) => x.words === words)) { ask(idea); return; }
    setWords(idea.words); field.current?.focus();
  };
  useEffect(() => { if (large) field.current?.focus(); }, [large, none]);
  const shown = showingOf(s), pictures = shown.list;
  const give = (): void => {
    const mine = pictures, text = wordsFor(words, mine);
    if (busy || shown.busy || offer || text.length < 3) return;
    leave(() => {
      setBusy(true); setWrong('');
      void giveTask(s, text, scene, mine).then((no) => { if (no === null) { setWords(''); shown.sent(mine); onStart(); } else setWrong(no); }, (e: Error) => setWrong(e.message)).finally(() => setBusy(false));
    });
  };
  const next = (): void => { const to = (at + SHOWN) % IDEAS.length; setAt(to); sessionStorage.setItem(AT, String(to)); };
  const show = (): void => { s.views.show('agent'); onStart(); };
  const title = large ? <h1>What do you want to make?</h1> : <h2>What do you want to make?</h2>;
  if (!s.token) return <div class={`wish${large ? ' large' : ''}`}>{title}<p>Agents need the program behind this page. Close it and start the studio with <code>pnpm studio</code>.</p></div>;
  if (round) return <div class={`wish${large ? ' large' : ''}`}>{title}
    <p>An agent has a task already{round.words ? <>: <q>{round.words}</q></> : '.'} Look at its work and keep or undo it, then give the next one.</p>
    <p class="wish-row"><button class="main" onClick={show}>Open the Agent view</button></p></div>;
  if (none) return <div class={`wish${large ? ' large none' : ''}`}>{title}
    {large ? <><section><p>You say it, and an agent on this computer builds it in front of you. The studio works with these three, through the account that you have there. It found none yet.</p><GetAgents session={s} /></section><ByHand s={s} scene={scene} leave={leave} onStart={onStart} /></>
      : <><ByHand s={s} scene={scene} leave={leave} onStart={onStart} /><p>An agent can build it for you too. <button type="button" class="link" onClick={show}>Get an agent</button></p></>}</div>;
  return <form class={`wish${large ? ' large' : ''}`} onSubmit={(e) => { e.preventDefault(); give(); }}>
    {title}
    <textarea ref={field} autofocus={large} class="text" rows={large ? 3 : 1} maxLength={2000} aria-label="What do you want to make?" placeholder={large ? 'Describe a film or a scene. Include the action, the sound and how it should end.' : 'An agent builds it here, and you watch'} value={words} disabled={busy}
      onInput={(e) => { ask(null); setWords(e.currentTarget.value); }} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); give(); } }} />
    <AddPictures session={s} />
    <div class="wish-row"><AgentChoice session={s} /><button class="main" type="submit" disabled={busy || !!offer || shown.busy || wordsFor(words, pictures).length < 3}>{busy ? 'Starting' : chosen ? `Give to ${chosen.name}` : 'Send task'}</button></div>
    {wrong && <p class="error" role="alert">{wrong}</p>}
    {large && chosen && <small>{scene === 'new' && 'Starts on an empty stage. '}Uses your {chosen.name} account. Stop or review the work here.</small>}
    <div class="wish-ideas">{offer ? <div role="group" aria-label="Replace your draft">
      <p role="status">Replace your words with “{offer.short}”?</p>
      <p class="wish-row"><button type="button" onClick={() => { ask(null); field.current?.focus(); }}>Keep my words</button>
        <button type="button" onClick={() => { setWords(offer.words); ask(null); field.current?.focus(); }}>Use the idea</button></p>
    </div> : <><p>Try an idea and make it your own</p>
      <ul>{ideasFrom(at, SHOWN).map((x: Idea) => <li key={x.short}><button type="button" disabled={busy} title={x.words} onClick={() => suggest(x)}>{x.short}</button></li>)}</ul>
      <button type="button" class="link" onClick={next}>Other ideas</button></>}</div>
  </form>;
}

/** First things on the empty stage, whose plinth is 22 high. Each is a part of the Library with a few of its values. */
const FIRST: readonly { readonly name: string; readonly part: string; readonly label: string; readonly params: Readonly<Record<string, ParamValue>> }[] = [
  { name: 'A glass ball', part: 'shape.sphere', label: 'Glass ball', params: { diameter: 96, y: 22, material: 'glass', color: [0.62, 0.9, 0.86] } },
  { name: 'A golden ring', part: 'shape.torus', label: 'Golden ring', params: { diameter: 120, thickness: 22, y: 71, tilt: 90, turn: 28, material: 'gold' } },
  { name: 'A block of oak', part: 'shape.box', label: 'Block of oak', params: { width: 88, height: 88, depth: 88, rounding: 5, y: 22, turn: 32, material: 'oak' } },
  { name: 'A word of yours', part: 'shape.text', label: 'Word', params: { text: 'Hello', size: 62, depth: 20, weight: 150, y: 22, turn: -8, material: 'brass' } },
];
/** The way without an agent. One press puts something on the stage and opens its values, so nobody stands before an empty room. */
function ByHand({ s, scene, leave, onStart }: { s: Session; scene: 'new' | 'open'; leave: (then: () => void) => void; onStart: () => void }): JSX.Element {
  const begin = (f: (typeof FIRST)[number]): void => leave(() => {
    if (scene === 'new') s.blank();
    const g = s.engine.registry.resolve(f.part), { edits, id } = adding(s.document, s.engine.registry, g, null, s.activeShot.id);
    if (!s.edit(edits.map((e) => (e.op === 'add-node' && e.value.id === id ? { ...e, value: { ...e.value, label: f.label, params: f.params } } : e)), `Add ${f.label}`)) return;
    s.set({ selected: id }); s.views.show('settings');
    s.tell({ text: `${f.label} stands on the stage. Change it under Settings, or drag in the picture to look around it.`, action: { label: 'Add more from the Library', run: () => s.views.show('library') } });
    onStart();
  });
  return <section class="by-hand"><h2>Make it yourself</h2><p>Put a first thing on the stage and change it as you like. No agent is needed for that.</p><ul>{FIRST.map((f) => <li key={f.name}><button type="button" onClick={() => begin(f)}>{f.name}</button></li>)}</ul></section>;
}

/** Lies over the picture of a new scene until something is in it or an agent has a task. */
export function FirstStep({ session: s }: { session: Session }): JSX.Element | null {
  const [gone, setGone] = useState<unknown>(null), d = s.document, v = workOf(s).view;
  useDesk(s);
  // An old task may wait for days. Only one that somebody is about to take hides this.
  if (d.name !== 'untitled' || s.unsaved || s.presenting || s.engine.timeline.entries.length > 1 || gone === d || v?.round || (v?.tasks.length && takesTasks(s))) return null;
  return <section class="first-step" aria-label="New scene">
    <Ask session={s} scene="open" leave={(then) => then()} onStart={() => setGone(d)} />
    <p class="wish-row"><button onClick={() => { s.views.show('library'); setGone(d); }}>Choose parts myself</button><button onClick={() => setGone(d)}>Hide this</button></p>
  </section>;
}
