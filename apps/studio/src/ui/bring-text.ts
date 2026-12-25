import type { Diagnostic } from '@genesis/sdk';
/** Pure words and checks for projects that come from somebody else. */
export const PROJECT_ENDING = '.genesis';
export const isProjectFile = (name: string): boolean => name.toLowerCase().endsWith(PROJECT_ENDING);

/** Characters that change how a line looks without being seen: they turn the direction of the text, take no space, or control a terminal. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/gu;
const nameOf = (c: string): string => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`;
/** The text of a foreign file as it is, with everything in sight that would otherwise be hidden. */
export function inSight(text: string): { text: string; hidden: number } {
  let hidden = 0;
  return { text: text.replace(/\r\n/g, '\n').replace(HIDDEN, (c) => { hidden++; return nameOf(c); }), hidden };
}
/** A name from a foreign file, short and on one line, so that it cannot pass for words of the studio. */
export const shortName = (name: string, most = 80): string => { const t = inSight(name.replace(/\s+/g, ' ')).text.trim(); return t.length > most ? `${t.slice(0, most - 1)}…` : t || 'Without a name'; };
export const sizeOf = (bytes: number): string => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
/** Names in a sentence. A long list ends with a number. */
export function listed(names: readonly string[], most = 5): string {
  const all = names.map((n) => shortName(n, 60)), shown = all.length > most ? [...all.slice(0, most - 1), `${all.length - most + 1} more`] : all;
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
/** For a project whose code was taken out, or never let in: what is missing, and how it comes back. */
export const inPlainWords = (d: Diagnostic): Diagnostic => (d.code === 'generator.unknown' && d.message.includes('"made.') ? { severity: 'error', code: d.code, message: `This project needs code that is not in your studio: ${/"(made\.[^"]+)"/.exec(d.message)?.[1] ?? 'unknown'}.`, hint: 'Bring the project in again from its file, and say yes to its code. Code that you took out is kept in packages/library/.removed.' } : d);
/** A title as the name of a file. */
export const slug = (title: string): string => title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
