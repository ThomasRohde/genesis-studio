import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AgentChoice, agentPrograms, chosenProgram, giveTask } from './agent-start.tsx';
import { IDEAS, ideasFrom, type Idea } from './ideas.ts';
import type { Session } from './session.ts';
import { workOf } from './work.ts';
import './ask.css';

/** Where each agent explains how to install it and sign in. */
const PAGES: Readonly<Record<string, string>> = { claude: 'https://code.claude.com/docs/en/setup', codex: 'https://developers.openai.com/codex/cli', antigravity: 'https://antigravity.google/docs/cli/install' };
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
 * One field for what a person wants to make, and ideas that start an agent with one click.
 * `scene` says whether the agent begins on a new stage or in the open scene. `leave` asks about work that is not saved.
 */
export function Ask({ session: s, scene, leave, onStart, large }: { session: Session; scene: 'new' | 'open'; leave: (then: () => void) => void; onStart: () => void; large?: boolean }): JSX.Element {
  const [words, write] = useState(() => sessionStorage.getItem(WORDS) ?? ''), [at, setAt] = useState(firstIdea), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(''), field = useRef<HTMLTextAreaElement>(null);
  const programs = agentPrograms(s), w = workOf(s), { round } = w, chosen = chosenProgram(s), none = programs?.every((p) => !p.installed) ?? false;
  const setWords = (x: string): void => { write(x); sessionStorage.setItem(WORDS, x); };
  useEffect(() => { if (large) field.current?.focus(); }, [large, none]);
  const give = (text: string, own: boolean): void => {
    if (busy || text.trim().length < 3) return;
    leave(() => {
      setBusy(true); setWrong('');
      void giveTask(s, text.trim(), scene).then((no) => { if (no === null) { if (own) setWords(''); onStart(); } else setWrong(no); }, (e: Error) => setWrong(e.message)).finally(() => setBusy(false));
    });
  };
  const next = (): void => { const to = (at + SHOWN) % IDEAS.length; setAt(to); sessionStorage.setItem(AT, String(to)); };
  const show = (): void => { s.views.show('agent'); onStart(); };
  const title = large ? <h1>What do you want to make?</h1> : <h2>What do you want to make?</h2>;
  if (!s.token) return <div class={`wish${large ? ' large' : ''}`}>{title}<p>Agents need the program behind this page. Close it and start the studio with <code>pnpm studio</code>.</p></div>;
  if (round) return <div class={`wish${large ? ' large' : ''}`}>{title}
    <p>An agent has a task already{round.words ? <>: <q>{round.words}</q></> : '.'} Look at its work and keep or undo it, then give the next one.</p>
    <p class="wish-row"><button class="main" onClick={show}>Open the Agent view</button></p></div>;
  if (none) return <div class={`wish${large ? ' large' : ''}`}>{title}
    <p>You say it, and an agent on this computer builds it in front of you. The studio found none yet. It works with these three, through the account that you have there:</p>
    <ul class="wish-agents">{programs!.map((p) => <li key={p.id}><b>{p.name}</b><button onClick={() => window.open(PAGES[p.id], '_blank', 'noopener')}>How to install it</button></li>)}</ul>
    <ol class="wish-steps"><li>Install one of them.</li><li>Open a terminal, start it once and sign in.</li><li>Close the studio and open it again.</li></ol></div>;
  return <form class={`wish${large ? ' large' : ''}`} onSubmit={(e) => { e.preventDefault(); give(words, true); }}>
    {title}
    <textarea ref={field} autofocus={large} class="text" rows={large ? 3 : 1} maxLength={2000} aria-label="What do you want to make?" placeholder={large ? 'Describe it as you would to a friend. An agent builds it here, and you watch.' : 'An agent builds it here, and you watch'} value={words} disabled={busy}
      onInput={(e) => setWords(e.currentTarget.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); give(words, true); } }} />
    <div class="wish-row"><AgentChoice session={s} /><button class="main" type="submit" disabled={busy || words.trim().length < 3}>{busy ? 'Starting' : 'Make it'}</button></div>
    {wrong && <p class="error" role="alert">{wrong}</p>}
    <div class="wish-ideas"><p>{chosen ? `Or let ${chosen.name} begin with one of these` : 'Or begin with one of these'}</p>
      <ul>{ideasFrom(at, SHOWN).map((x: Idea) => <li key={x.short}><button type="button" disabled={busy} title={`${chosen ? `Starts ${chosen.name} at once` : 'The task'}: ${x.words}`} onClick={() => give(x.words, false)}>{x.short}</button></li>)}</ul>
      <button type="button" class="link" onClick={next}>Other ideas</button></div>
  </form>;
}

/** Lies over the picture of a new scene until something is in it or an agent has a task. */
export function FirstStep({ session: s }: { session: Session }): JSX.Element | null {
  const [gone, setGone] = useState<unknown>(null), d = s.document, v = workOf(s).view;
  if (d.name !== 'untitled' || s.unsaved || s.presenting || s.engine.timeline.entries.length > 1 || gone === d || v?.round || v?.tasks.length) return null;
  return <section class="first-step" aria-label="New scene">
    <Ask session={s} scene="open" leave={(then) => then()} onStart={() => setGone(d)} />
    <p class="wish-row"><button onClick={() => { s.views.show('library'); setGone(d); }}>Choose parts myself</button><button onClick={() => setGone(d)}>Hide this</button></p>
  </section>;
}
