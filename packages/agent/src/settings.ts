import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { GenesisError } from '@genesis/sdk';
import { PERMISSIONS, type Permission, type Permissions, type SettingsView } from './settings-commands.ts';

const NAMES = Object.keys(PERMISSIONS) as readonly Permission[];
const every = (on: boolean): Permissions => Object.fromEntries(NAMES.map((n) => [n, on])) as Record<Permission, boolean>;

/** The switch that a command of an agent needs. `FREE` names the commands that need none, so that nobody forgets a new one. */
const NEEDS: Readonly<Record<string, Permission>> = {
  'sound.review': 'review', 'sound.store': 'record', 'sound.import': 'bring', 'model.bring': 'bring', 'sound.takes': 'look', 'sound.remix': 'film', 'studio.look': 'look', 'studio.show': 'show', 'studio.measure': 'measure',
  'scene.open': 'change', 'scene.create': 'change', 'scene.edit': 'change', 'scene.undo': 'change', 'scene.redo': 'change', 'scene.save': 'change', 'project.save': 'change', 'project.remove': 'change', 'sound.set': 'change',
  'production.propose': 'change', 'production.note': 'change', 'production.create': 'change', 'production.copy': 'change', 'production.checkpoint': 'change', 'production.add': 'change', 'mix.edit': 'change', 'sequence.edit': 'change', 'production.edit': 'change',
  'sound.compose': 'code', 'source.write': 'code', 'sound.write': 'code', 'mix.render': 'film', 'sequence.render': 'film', 'renders.clear': 'film', 'job.resume': 'film', 'render.video': 'film', 'film.reel': 'film',
};
export const FREE: readonly string[] = [
  'host.status', 'host.stop', 'studio.open', 'settings.get', 'job.status', 'job.cancel', 'job.pause', 'model.list', 'renders.list', 'renders.verify', 'render.frame', 'render.sheet', 'web.save',
  'scene.list', 'scene.get', 'scene.use', 'scene.kept', 'scene.history', 'scene.validate', 'scene.inspect', 'camera.inspect', 'project.list', 'project.versions', 'project.read',
  'production.compare', 'sequence.plan', 'production.list', 'production.read',
  'source.list', 'source.read', 'source.check', 'source.trial', 'source.guide', 'scene.guide', 'generators.list', 'generators.describe',
  // Words, waiting, and taking back what the agent did itself.
  'sound.list', 'sound.state', 'sound.begin', 'sound.work', 'sound.undo', 'sound.measure', 'sound.render', 'sound.listen', 'sound.wait', 'sound.answer',
  'work.state', 'work.wait', 'work.begin', 'work.picture', 'work.say', 'work.answer', 'work.reject', 'work.show',
];
/** What a call needs. A few depend on what is asked for. */
export function needsOf(method: string, input: unknown): readonly Permission[] {
  const i = (input ?? {}) as { picture?: unknown; bring?: unknown };
  return [...(NEEDS[method] ? [NEEDS[method]] : []), ...(method === 'sound.remix' ? ['look' as const] : []), ...(method === 'model.bring' || method === 'sound.compose' ? ['change' as const] : []), ...(method === 'studio.look' && i.picture === true ? ['picture' as const] : []), ...(method === 'scene.use' && i.bring === true ? ['change' as const] : [])];
}

type Kept = Pick<SettingsView, 'agents' | 'updates' | 'ask'>;
/** The settings in a text, or null when it is damaged. A switch that is missing is on, because an older studio did not know it. */
export function parseSettings(text: string): Kept | null {
  let x: unknown;
  try { x = JSON.parse(text); } catch { return null; }
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const { agents = {}, updates = true, ask = false } = x as { agents?: unknown; updates?: unknown; ask?: unknown };
  if (typeof updates !== 'boolean' || typeof ask !== 'boolean' || typeof agents !== 'object' || agents === null || Array.isArray(agents)) return null;
  const given = agents as Record<string, unknown>;
  if (NAMES.some((n) => Object.hasOwn(given, n) && typeof given[n] !== 'boolean')) return null;
  return { agents: { ...every(true), ...Object.fromEntries(NAMES.filter((n) => Object.hasOwn(given, n)).map((n) => [n, given[n]])) } as Permissions, updates, ask };
}

/**
 * The settings of the app that the host has to know, one file for all hosts of the project. The file is read again for each question, so a
 * change by another host counts at once. Without a file everything is allowed. A damaged file never opens anything: the last good settings
 * stay, and when there are none, agents may do nothing of it until the person chooses again.
 *
 * It rules what agents do through the studio. An agent with a shell of its own can write any file of the project, this one too.
 */
export class Settings {
  private readonly file: string;
  private readonly changed: (v: SettingsView) => void;
  private good: Kept | null = null;
  private told = '';
  constructor(file: string, changed: (v: SettingsView) => void) { this.file = file; this.changed = changed; this.told = JSON.stringify(this.read()); }

  private read(): SettingsView {
    let text: string | null = null, there = true;
    try { text = readFileSync(this.file, 'utf8'); } catch (e) { there = (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
    if (!there) return { ...(this.good = { agents: every(true), updates: true, ask: false }), problem: null };
    const found = text === null ? null : parseSettings(text);
    if (found) return { ...(this.good = found), problem: null };
    return this.good ? { ...this.good, problem: 'The file with these settings is damaged. The last settings still hold.' } : { agents: every(false), updates: false, ask: true, problem: 'The file with these settings is damaged, so agents may do none of this until you choose again.' };
  }
  view(): SettingsView {
    const v = this.read(), now = JSON.stringify(v);
    if (now !== this.told) { this.told = now; this.changed(v); }
    return v;
  }
  allows(p: Permission): boolean { return this.view().agents[p]; }
  /** Refuses what the person has switched off. */
  check(needs: readonly Permission[]): void {
    if (needs.length === 0) return;
    const { agents, problem } = this.view(), off = needs.find((p) => !agents[p]);
    if (off) throw new GenesisError({ severity: 'error', code: 'agent.permission', message: problem ? 'the settings of the studio are damaged, so agents may not do this now' : `the person has switched off "${PERMISSIONS[off]}" for agents`, hint: 'go on without it, or ask the person. The switch is in the view App settings. A command in a terminal counts as an agent' });
  }
  set(change: { readonly [P in Permission]?: boolean | undefined }, search?: boolean, each?: boolean): SettingsView {
    const was = this.read(), updates = search ?? was.updates, ask = each ?? was.ask, agents = { ...was.agents, ...Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)) };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.new`, `${JSON.stringify({ agents, updates, ask }, null, 2)}\n`); renameSync(`${this.file}.new`, this.file);
    return this.view();
  }
}

export function guidance(view: SettingsView): string {
  const off = NAMES.filter((p) => !view.agents[p]).map((p) => p + ' (' + PERMISSIONS[p] + ')');
  return 'Disabled permissions: ' + (off.join(', ') || 'none') + '. ' +
    (view.ask ? 'Generation also needs a recording decision.' : 'Generation can spend account allowance.');
}

type Request = { id: string; method: string; permissions: string[]; input: unknown };
/** A decision resolves only the suspended invocation. No reusable grant is issued. */
export class Questions {
  private waiting = new Map<string, { window: string; agent: string; request: Request; off: Permission[]; finish: (allow: boolean | 'settings') => void }>();
  list(window: string) {
    return [...this.waiting.values()].filter((q) => q.window === window).map((q) => q.request);
  }
  answer(window: string, id: string, allow: boolean) {
    const q = this.waiting.get(id);
    if (!q || q.window !== window) throw new Error('This request is no longer available.');
    q.finish(allow);
    return { allow };
  }
  /** The switches hold for every window, so a request in another one goes on too. */
  enabled(view: SettingsView) {
    for (const q of this.waiting.values()) {
      if (!view.problem && q.off.every((p) => view.agents[p])) q.finish('settings');
    }
  }
  cancel(agent?: string) {
    for (const q of this.waiting.values()) if (!agent || q.agent === agent) q.finish(false);
  }
  ask(window: string, agent: string, method: string, input: unknown, off: Permission[], signal: AbortSignal, changed: () => void) {
    signal.throwIfAborted();
    if (this.waiting.size >= 8) throw new Error('Finish the pending permission requests first.');
    const id = randomUUID(), request = { id, method, input, permissions: off.map((p) => PERMISSIONS[p]) };
    return new Promise<boolean | 'settings'>((resolve) => {
      const cancel = () => finish(false);
      const finish = (allow: boolean | 'settings') => {
        signal.removeEventListener('abort', cancel);
        this.waiting.delete(id);
        changed();
        resolve(allow);
      };
      this.waiting.set(id, { window, agent, request, off, finish });
      signal.addEventListener('abort', cancel, { once: true });
      changed();
    });
  }
}
