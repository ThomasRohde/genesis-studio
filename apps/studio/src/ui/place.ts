/**
 * How any view tells the shared editor what to show, and learns where a person is in it: `session.reveal(place)` and
 * `session.codeAt`. Only the newest place counts. While the Code view is closed it waits there. Nothing here writes a file.
 */
export interface Place {
  /** A file as `source.list` names it, such as `packages/library/src/surface/metals.ts`. */
  readonly file?: string;
  /** A node of the scene, in place of a file. The editor opens the source of its generator. */
  readonly node?: string;
  /** Text to look for, such as `export const gearTick`. It stays right when lines move, so it wins over `line`. */
  readonly find?: string;
  /** Lines from 1, first and last. */
  readonly line?: number; readonly to?: number;
  /**
   * A person who selects something always gets there. An agent does not pull a person away: while somebody works in the
   * editor or has edits there that are not saved, its place waits behind a button.
   */
  readonly by: 'person' | 'agent';
  /** Puts the cursor into the text and opens the Code view. Leave it out when a selection in another view keeps the keyboard. */
  readonly focus?: boolean;
}
/** The line that a person chose in the editor. A place that was only shown does not count, so two views cannot chase each other. */
export interface CodeAt { readonly file: string; readonly line: number }

/** A piece of code that somebody else changed: the old text shows struck through before the new one. It changes nothing in the file. */
export interface Change {
  readonly line: number;
  /** Columns from 1, `to` is behind the last character. */
  readonly from: number; readonly to: number;
  readonly was: string;
  /** The text that must stand there. When the file says something else, the mark is left out. */
  readonly now: string;
}

/** The lines that a place means in a text, or null when it names none that exist. */
export function linesOf(p: Place, text: string): { readonly from: number; readonly to: number } | null {
  const lines = text.split('\n'), at = p.find ? text.indexOf(p.find) : -1;
  if (p.find && at >= 0) {
    const from = text.slice(0, at).split('\n').length, last = from + p.find.split('\n').length - 1;
    // With both line numbers given, the height of the passage counts, wherever it stands now.
    return { from, to: Math.min(lines.length, p.line !== undefined && p.to !== undefined ? Math.max(last, from + p.to - p.line) : last) };
  }
  if (p.line === undefined || p.line < 1 || p.line > lines.length) return null;
  return { from: p.line, to: Math.min(lines.length, Math.max(p.line, p.to ?? p.line)) };
}
