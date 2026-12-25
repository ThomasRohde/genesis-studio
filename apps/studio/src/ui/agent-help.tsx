import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { agentPrograms, chosenProgram, lookAgain, signsIn, stateOf, untilSignedIn, useDesk } from './agent-start.tsx';
import type { Session } from './session.ts';
import { agentText, inApp } from './welcome.tsx';
import { workOf } from './work.ts';
import './agent-help.css';

/** Copies a text and says so for a moment. */
export function Copy({ text, name, what, main, onCopy }: { text: string; name: string; /** For somebody who does not see the text beside it. */ what: string; main?: boolean; onCopy?: () => void }): JSX.Element {
  const [said, say] = useState('');
  useEffect(() => { if (!said) return; const t = setTimeout(() => say(''), 2500); return () => clearTimeout(t); }, [said]);
  return <button type="button" class={main ? 'main' : ''} aria-label={said || what} onClick={() => { navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Select the text and press Ctrl+C')); onCopy?.(); }}>{said || name}</button>;
}

/** How to get an agent, for a computer that has none. The lines come from the documentation of each program. */
export function GetAgents({ session: s }: { session: Session }): JSX.Element | null {
  const programs = agentPrograms(s), [said, say] = useState(''), copied = useRef(false);
  const look = async (asked: boolean): Promise<void> => {
    if (asked) say('Looking');
    try { const found = await lookAgain(s); if (asked || found) say(found ? '' : 'The studio still finds none. Has the installation in the other window finished?'); } catch (e) { say(e instanceof Error ? e.message : String(e)); }
  };
  // Somebody who copied a line goes to another window and comes back when it is done.
  useEffect(() => { const back = (): void => { if (copied.current) void look(false); }; addEventListener('focus', back); return () => removeEventListener('focus', back); }, []);
  if (!programs) return null;
  const terminal = stateOf(s)!.terminal;
  return <div class="get-agents">
    <ul>{programs.map((p) => <li key={p.id}><p><b>{p.name}</b><button type="button" class="link" title={p.page} onClick={() => window.open(p.page, '_blank', 'noopener')}>About it</button></p>
      <p class="line"><code>{p.install}</code><Copy text={p.install} name="Copy" what={`Copy the line that installs ${p.name}`} onCopy={() => { copied.current = true; }} /></p></li>)}</ul>
    <ol><li>Copy the line of the one that you have an account for.</li><li>{terminal === 'PowerShell' ? 'Open PowerShell from the Start menu, paste the line there and press Enter.' : 'Open the app Terminal, paste the line there and press Enter.'}</li><li>Come back here when it has finished.</li></ol>
    <p class="again"><button type="button" onClick={() => void look(true)}>Look again</button>{said && <span role="status">{said}</span>}</p>
  </div>;
}

/** Stands above everything else in the Agent view when nobody is signed in to the chosen agent. The task waits and starts by itself. */
export function SignIn({ session: s }: { session: Session }): JSX.Element | null {
  useDesk(s);
  const p = signsIn(s), [open, setOpen] = useState(false), [said, say] = useState('');
  useEffect(() => { setOpen(false); say(''); }, [p?.id]);
  if (!p?.signin) return null;
  const waits = (workOf(s).view?.tasks.length ?? 0) > 0, app = window.genesisApp, check = async (): Promise<void> => { say('Asking'); try { say(await untilSignedIn(s, p.id) ? '' : `${p.name} says that nobody is signed in yet.`); } catch (e) { say(e instanceof Error ? e.message : String(e)); } };
  const line = <p class="line"><code>{p.signin}</code><Copy text={p.signin} name="Copy" what={`Copy the line that signs in to ${p.name}`} main={!app} onCopy={() => { setOpen(true); void untilSignedIn(s, p.id).catch(() => undefined); }} /></p>;
  return <section class="sign-in" role="alert">
    <h3>Sign in to {p.name} first</h3>
    <p>{p.name} is on this computer, but nobody is signed in. {waits ? 'Your task is kept, and it starts by itself as soon as you are.' : ''}</p>
    {app ? <p class="again"><button type="button" class="main" onClick={() => { app.do(`agents.signin.${p.id}`); setOpen(true); void untilSignedIn(s, p.id).catch(() => undefined); }}>Sign in to {p.name}</button></p>
      : <><p>Open {stateOf(s)!.terminal}, paste this line and press Enter.</p>{line}</>}
    {open && <p role="status">{said || 'Go on in the window that opens, and then in your browser. The studio waits for it.'}</p>}
    {open && app && <details><summary>No window opened</summary><p>Open {stateOf(s)!.terminal}, paste this line and press Enter.</p>{line}</details>}
    {open && <p class="again"><button type="button" onClick={() => void check()}>I am signed in</button></p>}
  </section>;
}

/** For a person who starts an agent in a terminal of their own. The installed app has no project folder that they would know. */
export function OwnAgent({ session: s }: { session: Session }): JSX.Element {
  const [host, setHost] = useState<string | null>(null), app = window.genesisApp;
  useEffect(() => { s.call<{ name?: string }>('host.status', {}).then((r) => setHost(r.name ?? ''), () => setHost('')); }, []);
  if (host === null) return <p class="hint">Asking the host</p>;
  return <div class="own-agent">
    {inApp(host) ? <><p class="hint">Connect your agent to the studio once. Copy the command for it and run it in a terminal.</p>
      {app && <p class="again"><button type="button" onClick={() => app.do('agents.claude')}>Command for Claude Code</button><button type="button" onClick={() => app.do('agents.codex')}>Command for Codex</button></p>}
      <p class="hint">Then start your agent and give it this text. You see here what it does.</p></> : <p class="hint">Start your agent in the folder of the project and give it this text. You see here what it does.</p>}
    <p class="again"><Copy text={agentText(host)} name="Copy the text for it" what="Copy the text for your agent" main /></p>
  </div>;
}
/** Null when an agent is there, or when the person starts one on their own. */
export const noAgent = (s: Session): boolean => chosenProgram(s) === null && (agentPrograms(s)?.every((p) => !p.installed) ?? false);
