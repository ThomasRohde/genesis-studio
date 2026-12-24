/** Why a source file does not load, in words for a person. The browser only says that an import failed. The reason comes over Vite's socket. */
export interface Reason { readonly message: string; readonly where: string; readonly path: string }

/** Path inside the project, from a path on disk or an address of the dev server. */
export const inProject = (file: string): string => file.replaceAll('\\', '/').replace(/[?#].*$/, '').replace(/^.*\/(?=(apps|packages|scenes)\/)/, '').replace(/^(\.\.\/)+/, '');
/** Takes the first real sentence out of a compiler report, and the line out of its frame. */
export function readReason(report: string, file = '', line?: number): Reason {
  const lines = report.split('\n').map((l) => l.trim()).filter(Boolean), said = lines.find((l) => !/^Transform failed with/.test(l)) ?? lines[0] ?? 'no reason given';
  const at = line ?? /\[ .*:(\d+):\d+ \]/.exec(report)?.[1], path = inProject(file);
  return { message: said.replace(/^\[[A-Z_]+\] (Error: )?/, ''), where: path && at ? `${path}:${at}` : path, path };
}

const told: { at: number; reason: Reason }[] = [];
import.meta.hot?.on('vite:error', ({ err }) => { told.push({ at: performance.now(), reason: readReason(err.message, err.loc?.file ?? err.id, err.loc?.line) }); told.splice(0, told.length - 20); });

const unread = (e: unknown): boolean => /dynamically imported module|Importing a module/.test(String(e));
/** The reason behind a failed import that began at `since`. With a path, only a report about that file counts. */
export async function reasonOf(e: unknown, since: number, path?: string): Promise<Reason> {
  const find = (): Reason | undefined => told.findLast((x) => x.at >= since && (!path || x.reason.path === path))?.reason;
  // The report arrives a moment before or after the failure.
  if (import.meta.hot && unread(e)) for (let i = 0; i < 20 && !find(); i++) await new Promise((r) => setTimeout(r, 50));
  const f = unread(e) ? find() : undefined;
  if (f) return f;
  // Lines in a stack are those of the served file, so only the file counts.
  const url = /https?:\/\/[^\s)]+?\.tsx?/.exec(e instanceof Error ? (e.stack ?? '') : '')?.[0], from = path ?? (url ? inProject(url) : '');
  return { message: unread(e) ? 'it does not compile' : e instanceof Error ? e.message : String(e), where: from, path: from };
}
