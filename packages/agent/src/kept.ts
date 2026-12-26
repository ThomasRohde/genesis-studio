import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import type { Start } from './work.ts';

export interface KeptInfo { readonly id: string; readonly name: string; readonly title: string; readonly at: string; /** Who made the edits: a window, an agent, or work that made room for another scene. `yours` is work of a person that an agent moved aside. */ readonly from: 'window' | 'agent' | 'replaced' | 'yours' }
const ID = /^(window|agent|replaced|yours)-[A-Za-z0-9-]{1,80}$/;
const MOST = 50;

/**
 * Copies of scenes with edits that nobody has saved, so that a closed window, a crash or another agent cannot take them away.
 * A window and an agent each have one copy that follows their work and goes when they save. Only the list of automatic agent copies is bounded.
 */
export class Kept {
  private readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private file(id: string): string { if (!ID.test(id)) throw new GenesisError({ severity: 'error', code: 'kept.unknown', message: `there is no kept scene "${id}"`, hint: 'scene.kept lists them' }); return join(this.dir, `${id}.json`); }
  put(id: string, document: SceneDocument): string { return this.write(id, document); }
  /** A scene of a person with everything that a window needs to go on with it: its project, and how it was when it was saved last. */
  putStart(id: string, start: Start): string { return this.write(id, start); }
  private write(id: string, what: SceneDocument | Start): string {
    const file = this.file(id);
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(`${file}.new`, JSON.stringify(what));
    renameSync(`${file}.new`, file);
    // The work of a person never makes room for copies of agents, which can be many.
    const agents = this.list().filter((k) => k.from === 'agent' || k.from === 'replaced');
    for (const old of agents.slice(MOST)) rmSync(this.file(old.id), { force: true });
    return id;
  }
  drop(id: string): void { rmSync(this.file(id), { force: true }); }
  read(id: string): SceneDocument { const x = this.raw(id); return 'document' in x ? x.document : x; }
  start(id: string): Start { const x = this.raw(id); return 'document' in x ? x : { document: x, project: null, clean: null, unsaved: true }; }
  private raw(id: string): SceneDocument | Start {
    const file = this.file(id);
    if (!existsSync(file)) throw new GenesisError({ severity: 'error', code: 'kept.unknown', message: `there is no kept scene "${id}"`, hint: 'scene.kept lists them' });
    return JSON.parse(readFileSync(file, 'utf8')) as SceneDocument | Start;
  }
  /** Newest first. */
  list(): KeptInfo[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).map((f) => f.replace(/\.json$/, '')).filter((id) => ID.test(id)).flatMap((id) => {
      try { const d = this.read(id); return [{ id, name: d.name, title: d.title, at: statSync(this.file(id)).mtime.toISOString(), from: id.split('-')[0] as KeptInfo['from'] }]; } catch { return []; } // a file that was being written when the power went
    }).sort((a, b) => b.at.localeCompare(a.at));
  }
}
