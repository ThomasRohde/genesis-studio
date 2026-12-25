import { lstatSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

/** Takes away the links in a folder, and nothing that they lead to. */
function unlinkIn(dir: string): void {
  for (const name of readdirSync(dir)) {
    const at = join(dir, name), is = lstatSync(at, { throwIfNoEntry: false });
    if (is?.isSymbolicLink()) unlinkSync(at); else if (is?.isDirectory()) unlinkIn(at);
  }
}
/**
 * Deletes a folder, and never what its links lead to. The Node in Electron 45 follows a Windows junction when `rmSync` is recursive, and
 * empties the folder behind it. An agent may put such a link into its folder, so use this wherever a whole folder goes.
 */
export function removeFolder(dir: string, retries = 5): void {
  const is = lstatSync(dir, { throwIfNoEntry: false });
  if (!is) return;
  if (is.isSymbolicLink()) { unlinkSync(dir); return; }
  if (is.isDirectory()) unlinkIn(dir);
  rmSync(dir, { recursive: true, force: true, maxRetries: retries, retryDelay: 250 });
}
