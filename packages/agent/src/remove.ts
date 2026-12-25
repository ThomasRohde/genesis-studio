import { lstatSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

/** Another process may clear the same folder at the same time. What it took away first is no fault, and what is still there is one. */
function gentle<T>(at: string, f: () => T): T | null {
  for (let i = 0; ; i++) try { return f(); } catch (e) {
    // Windows shows a name for a moment after it was removed, and then refuses everything with it.
    try { if (!lstatSync(at, { throwIfNoEntry: false })) return null; } catch { /* neither here nor gone */ }
    if (i === 10) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}
/** Takes away the links in a folder, and nothing that they lead to. */
function unlinkIn(dir: string): void {
  for (const name of gentle(dir, () => readdirSync(dir)) ?? []) {
    const at = join(dir, name), is = gentle(at, () => lstatSync(at, { throwIfNoEntry: false }));
    if (is?.isSymbolicLink()) gentle(at, () => { unlinkSync(at); }); else if (is?.isDirectory()) unlinkIn(at);
  }
}
/**
 * Deletes a folder, and never what its links lead to. The Node in Electron 45 follows a Windows junction when `rmSync` is recursive, and
 * empties the folder behind it. An agent may put such a link into its folder, so use this wherever a whole folder goes.
 */
export function removeFolder(dir: string, retries = 5): void {
  const is = gentle(dir, () => lstatSync(dir, { throwIfNoEntry: false }));
  if (!is) return;
  if (is.isSymbolicLink()) { gentle(dir, () => { unlinkSync(dir); }); return; }
  if (is.isDirectory()) unlinkIn(dir);
  gentle(dir, () => { rmSync(dir, { recursive: true, force: true, maxRetries: retries, retryDelay: 250 }); });
}
