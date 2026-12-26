import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { compactActivity, type Act, type Live, type Typing } from '@genesis/agent/work-live';
import { useDesk } from './agent-start.tsx';
import type { Session } from './session.ts';
import { clockOf, spent, tint } from './work-words.ts';

/** Draws again each second, but only while something goes on. */
function useSeconds(on: boolean): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick(undefined as never), 1000); return () => clearInterval(t); }, [on]);
}
/** How long the agent that the studio started has worked, or how long it took. */
export function AgentClock({ session: s }: { session: Session }): JSX.Element | null {
  const run = useDesk(s).state?.run ?? null, works = run?.state === 'running';
  useSeconds(works);
  return run && works ? <time class="agent-clock" title={`${run.name} has worked for this long`}>{clockOf(Date.now() - run.since)}</time> : null;
}

/** A program that sends nothing for this long is quiet. The view then says so, because a person cannot see the difference between that and a fault. */
const QUIET_MS = 4000, LONG_MS = 20_000;
const SHOWN = 3;
/** What the agent does at this moment. The list above it has what the agent changed. This is everything else, and it is gone when the agent is gone. */
export function AgentNow({ session: s, review }: { session: Session; review: boolean }): JSX.Element | null {
  const { state } = useDesk(s), [all, setAll] = useState(false), live: Live | null = state?.run?.state === 'running' ? state.live : null, list = useRef<HTMLUListElement>(null);
  useSeconds(live !== null);
  const done = live?.acts.filter((a) => a.end !== null) ?? [], now = live?.acts.filter((a) => a.end === null) ?? [], last = done.at(-1);
  useEffect(() => { const e = list.current; if (e) e.scrollTop = e.scrollHeight; }, [last?.n, last?.times, all]);
  const compact = compactActivity(done);
  const quiet = live ? Date.now() - live.sign : 0, who = state?.run?.name ?? 'The agent';
  const noteOf = (a: Act): string | undefined => (quiet < QUIET_MS || (a.kind !== 'think' && a.kind !== 'say') ? a.note : `${who} has sent nothing for ${clockOf(quiet)}.${quiet < LONG_MS ? '' : ' It may be writing something long, which comes all at once.'}`);
  // The question at the end says it better.
  if (!live || (review && now.every((a) => a.kind === 'wait' || a.kind === 'think' || a.kind === 'say'))) return null;
  return <section class="agent-now" aria-label="What the agent does now">
    {done.length > 0 && <ul ref={list} class={all ? 'all' : ''}>{(all ? done : compact.slice(-SHOWN)).map((a) => <Done key={a.n} a={a} />)}</ul>}
    {(done.length > SHOWN || compact.length < done.length) && <button class="link" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${done.length}`}</button>}
    {now.map((a) => <p key={a.n} class="now"><i class="lamp on beat" /><span>{a.text}{a.times ? `, ${a.times} at once` : ''}{noteOf(a) && <small>{noteOf(a)}</small>}</span><time>{clockOf(Date.now() - a.at)}</time></p>)}
    {live.words && !live.typing && <p class="words">{live.words.replace(/[`*#]/g, '')}</p>}
    {live.typing && <Code t={live.typing} />}
  </section>;
}
function Done({ a }: { a: Act }): JSX.Element {
  // A fault that the agent repairs on its own is a part of its work. Only one that comes again and again asks for a person.
  const ms = a.end! - a.at, code = a.text.includes(' had a fault');
  if (a.skipped) return <li><span>{a.text}<small>Skipped, because you did not allow it</small></span></li>;
  return <li class={a.stuck ? 'stuck' : ''} title={a.problem}><span>{a.text}{a.times ? `, ${a.times} times` : ''}{a.stuck ? <small>This fails again and again: {a.problem} You can help with a note.</small> : a.problem && !code && <small>Not possible: {a.problem} It looks for another way.</small>}</span>{ms >= 2000 && <time>{spent(ms)}</time>}</li>;
}
/** The newest lines of the code, at the pace in which the agent writes them. */
function Code({ t }: { t: Typing }): JSX.Element {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => { const e = box.current; if (e) e.scrollTop = e.scrollHeight; }, [t.code]);
  return <figure><pre ref={box} aria-hidden="true">{tint(t.code).map(([kind, text], i) => (kind ? <span key={i} class={kind} children={text} /> : text))}{t.on && <i class="caret" />}</pre>
    <figcaption>{t.path.split('/').at(-1) || 'New code'}, {t.lines} {t.lines === 1 ? 'line' : 'lines'}</figcaption></figure>;
}
