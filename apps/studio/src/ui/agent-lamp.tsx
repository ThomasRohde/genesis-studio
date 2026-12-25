import type { JSX } from 'preact';
import { hasEnded, nameOfAgent } from './agent-start.tsx';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { workOf } from './work.ts';
import { statusOf } from './work-words.ts';
import './agent.css';

/** Stands in the bar of the window, so that the person knows what goes on while the view is closed. */
export function AgentLamp({ session }: { session: Session }): JSX.Element | null {
  const s = useSession(session), v = workOf(s).view, status = statusOf(v, nameOfAgent(s, v?.agent ?? null), undefined, hasEnded(s, v?.agent ?? null));
  // Without an agent there is nothing to say, and the menu Agents opens the view.
  if (!v || status.tone === 'off') return null;
  return <button class="agent-lamp" title={status.text} aria-pressed={s.views.shown.has('agent')} onClick={() => s.views.show('agent')}><i class={`lamp ${status.tone}`} />{status.short}</button>;
}
