import type { JSX } from 'preact';
import { statusHere, useDesk } from './agent-start.tsx';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { workOf } from './work.ts';
import './agent.css';

/** Stands in the bar of the window, so that the person knows what goes on while the view is closed. */
export function AgentLamp({ session }: { session: Session }): JSX.Element | null {
  const s = useSession(session), { state } = useDesk(s), v = workOf(s).view, now = state?.run?.state === 'running' ? state.live?.acts.at(-1) : undefined, status = statusHere(s);
  // Without an agent there is nothing to say, and the menu Agents opens the view.
  if (!v || (status.tone === 'off' && !now)) return null;
  // Its present step says more than "Agent works".
  const short = now && status.tone !== 'wait' ? now.text : status.short;
  return <button class="agent-lamp" title={status.text} aria-pressed={s.views.shown.has('agent')} onClick={() => s.views.show('agent')}><i class={`lamp ${now && status.tone !== 'wait' ? 'on beat' : status.tone}`} /><span>{short}</span></button>;
}
