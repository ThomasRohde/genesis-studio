import type { Diagnostic } from '@genesis/sdk';
import type { Session } from './session.ts';

const sentence = (t: string): string => `${t.replace(/^./, (x) => x.toUpperCase()).replace(/\.$/, '')}.`;
/** One problem as sentences for a notice. */
export const asSentences = (d: Pick<Diagnostic, 'message' | 'hint'> | undefined): string => (d ? [d.message, d.hint].filter((x): x is string => Boolean(x)).map(sentence).join(' ') : '');
/** Opens a scene. The picture lists what went wrong, so a notice says it only while the picture is out of sight. */
export async function openOrSay(s: Pick<Session, 'open' | 'problems' | 'views' | 'tell'>, name: string, title: string, version?: string): Promise<boolean> {
  const ok = await s.open(name, version);
  if (!ok && !s.views.shown.has('picture')) s.tell({ stays: true, text: `${title} does not open. ${asSentences(s.problems[0])}`.trim() });
  return ok;
}
