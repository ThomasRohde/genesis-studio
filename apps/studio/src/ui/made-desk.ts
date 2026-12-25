import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { inWords } from './bring-desk.ts';
import type { FileInfo } from './desk.ts';
import type { Session } from './session.ts';

/** Generators that were written in a studio, by an agent, by the person or by somebody who gave a project away. */
export const MADE = 'packages/library/src/made/';
const AFTER = 'genesis.after';
export const madeIn = (files: readonly FileInfo[]): FileInfo[] => files.filter((f) => f.path.startsWith(MADE) && f.path !== `${MADE}index.ts`);
/** Names of the parts of a scene that the code of a file makes. */
export const partsWith = (d: SceneDocument, ids: readonly string[]): string[] => d.nodes.filter((n) => ids.includes(n.generator.split('@')[0])).map((n) => n.label ?? n.id);

export type Taken = 'gone' | { readonly text: string; /** Something needs the code, and the person may take it out all the same. */ readonly needed: boolean };
/** The file goes aside, and the window begins anew, because code that has run once can only leave a page together with the page. */
export async function takeOut(s: Session, f: FileInfo, title: string, anyway: boolean, reload = (): void => location.reload()): Promise<Taken> {
  const parts = partsWith(s.document, f.generators);
  if (parts.length) return { text: `The open scene shows ${parts.join(', ')}. Take that out of the scene first, or open another scene.`, needed: false };
  try {
    const { movedTo } = await s.call<{ movedTo: string }>('source.remove', { path: f.path, anyway });
    sessionStorage.setItem(AFTER, `The code of ${title} no longer runs in this window. Other open windows keep it until they load again. Its text is kept in ${movedTo}.`);
    reload();
    return 'gone';
  } catch (e) { return { text: inWords(e), needed: toDiagnostics(e).some((d) => d.code === 'source.in-use') }; }
}
/** What this window wanted to say before it began anew. */
export function tellAfter(s: Pick<Session, 'tell' | 'notice'>): void {
  const text = sessionStorage.getItem(AFTER);
  sessionStorage.removeItem(AFTER);
  if (text && !s.notice) s.tell({ stays: true, text });
}
