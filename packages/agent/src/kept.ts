import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenesisError, type SceneDocument } from '@genesis/sdk';

export interface KeptInfo { readonly id: string; readonly name: string; readonly title: string; readonly at: string; /** Who made the edits: a window, an agent, or work that made room for another scene. */ readonly from: 'window' | 'agent' | 'replaced' }
const ID = /^(window|agent|replaced)-[A-Za-z0-9-]{1,80}$/;
const MOST = 50;

/**
 * Copies of scenes with edits that nobody has saved, so that a closed window, a crash or another agent cannot take them away.
 * A window and an agent each have one copy that follows their work and goes when they save. The oldest go when there are too many.
 */
export class Kept {
  private readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private file(id: string): string { if (!ID.test(id)) throw new GenesisError({ severity: 'error', code: 'kept.unknown', message: `there is no kept scene "${id}"`, hint: 'scene.kept lists them' }); return join(this.dir, `${id}.json`); }
  put(id: string, document: SceneDocument): string {
    const file = this.file(id);
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(file, JSON.stringify(document));
    for (const old of this.list().slice(MOST)) rmSync(this.file(old.id), { force: true });
    return id;
  }
  drop(id: string): void { rmSync(this.file(id), { force: true }); }
  read(id: string): SceneDocument {
    const file = this.file(id);
    if (!existsSync(file)) throw new GenesisError({ severity: 'error', code: 'kept.unknown', message: `there is no kept scene "${id}"`, hint: 'scene.kept lists them' });
    return JSON.parse(readFileSync(file, 'utf8')) as SceneDocument;
  }
  /** Newest first. */
  list(): KeptInfo[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).map((f) => f.replace(/\.json$/, '')).filter((id) => ID.test(id)).flatMap((id) => {
      try { const d = this.read(id); return [{ id, name: d.name, title: d.title, at: statSync(this.file(id)).mtime.toISOString(), from: id.split('-')[0] as KeptInfo['from'] }]; } catch { return []; } // a file that was being written when the power went
    }).sort((a, b) => b.at.localeCompare(a.at));
  }
}
