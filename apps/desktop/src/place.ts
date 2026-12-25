import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Three places that never mix.
 * - `program`: what the installer brought. The studio only reads it, and an update replaces it as a whole.
 * - `data`: what the app makes for itself on this computer, above all `studio`, the working copy that the host works in.
 * - `person`: what the person made. An update never writes over anything there.
 */
export interface Places { readonly program: string; readonly data: string; readonly person: string }

export const REPOSITORY = 'https://github.com/ThomasRohde/genesis-studio';

/** The two variables exist for tests, which must not touch the folders of a person. */
export function placesOf(resources: string, env: NodeJS.ProcessEnv = process.env): Places {
  const local = env['LOCALAPPDATA'] ?? (process.platform === 'darwin' ? join(homedir(), 'Library/Application Support') : env['XDG_DATA_HOME'] ?? join(homedir(), '.local/share'));
  return { program: join(resources, 'studio'), data: env['GENESIS_APP_DATA'] ?? join(local, 'Genesis Studio'), person: env['GENESIS_APP_FOLDER'] ?? join(homedir(), 'Genesis Studio') };
}
/** A test keeps its downloads in its own folder. */
export const downloadsOf = (usual: string, env: NodeJS.ProcessEnv = process.env): string => (env['GENESIS_APP_FOLDER'] ? join(env['GENESIS_APP_FOLDER'], 'Downloads') : usual);
export const studioOf = (p: Places): string => join(p.data, 'studio');
const exe = process.platform === 'win32' ? '.exe' : '';
/** The Node that agents use too. It is a copy outside the program folder, so that a waiting agent does not block an update. */
export const nodeOf = (p: Places): string => join(p.data, 'node', `node${exe}`);
export const encoderOf = (p: Places): string => join(p.program, 'ffmpeg');
export const launcherOf = (p: Places): string => join(p.data, 'mcp.mjs');
