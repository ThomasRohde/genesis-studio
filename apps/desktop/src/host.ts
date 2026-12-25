import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostEnv } from './layout.ts';
import { nodeOf, studioOf, type Places } from './place.ts';

/** The render host, through the same command line that agents use. It finds a running host or starts one. */
export interface Status { readonly studio: string; readonly pid: number; readonly windows: readonly unknown[]; readonly jobs: readonly { state: string; done: number; total: number; out: string }[] }
export class Host {
  private readonly places: Places;
  private readonly app: string;
  constructor(places: Places, app: string) { this.places = places; this.app = app; }
  private run(args: readonly string[], ms: number): Promise<string> {
    const root = studioOf(this.places);
    return new Promise((ok, no) => execFile(nodeOf(this.places), [join(root, 'packages/agent/src/cli.ts'), ...args], { cwd: root, env: hostEnv(this.places, this.app, process.env), timeout: ms, windowsHide: true, maxBuffer: 8 << 20 }, (e, out, err) => { if (e) no(new Error(err.trim() || e.message)); else ok(out); }));
  }
  /** Starts the host when there is none. */
  async status(): Promise<Status> { return JSON.parse(await this.run(['host.status'], 60_000)) as Status; }
  /** Null when no host runs. This starts none. */
  async running(): Promise<Status | null> {
    const file = join(studioOf(this.places), '.genesis/app/host.json');
    if (!existsSync(file)) return null;
    try { process.kill((JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid, 0); return await this.status(); } catch { return null; }
  }
  /** Waits until its files are free, because an update replaces them. */
  async stop(): Promise<void> {
    const s = await this.running();
    if (!s) return;
    await this.run(['host.stop', '--force'], 20_000).catch(() => undefined);
    for (let i = 0; i < 40; i++) { try { process.kill(s.pid, 0); } catch { return; } await new Promise((r) => setTimeout(r, 250)); }
    throw new Error('the program in the background did not stop');
  }
  get log(): string { return join(studioOf(this.places), '.genesis/app/host.log'); }
}
