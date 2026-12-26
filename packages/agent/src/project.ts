import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { ROOT } from './client.ts';
import { hashOf } from './source.ts';

/** Saved scenes with their earlier versions. Nothing here ever deletes a file: saving keeps the old text and removing moves it. */
export interface ProjectInfo { readonly name: string; readonly title: string; readonly savedAt: string; readonly versions: number }
export interface ProjectVersion { readonly version: string; readonly title: string; readonly savedAt: string }
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const NAME = /^[a-z0-9-]+$/, VERSION = /^\d{8}-\d{9}$/;
const stampOf = (ms: number): string => new Date(ms).toISOString().replace(/[-:.Z]/g, '').replace('T', '-');
const timeOf = (v: string): string => v.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(\d{3})$/, '$1-$2-$3T$4:$5:$6.$7Z');

export class Projects {
  private readonly root: string;
  constructor(root = join(ROOT, 'scenes')) { this.root = root; }
  private file(name: string): string { if (!NAME.test(name)) throw fail('project.name', `"${name}" is not a project name`, 'use small letters, digits and hyphens'); return join(this.root, 'saved', `${name}.scene.json`); }
  private shelf(name: string): string { return join(this.root, 'saved/.versions', name); }
  private existing(name: string): string { const f = this.file(name); if (!existsSync(f)) throw fail('project.unknown', `there is no project "${name}"`); return f; }
  private stamps(name: string): string[] { const s = this.shelf(name); return existsSync(s) ? readdirSync(s).map((f) => f.replace(/\.scene\.json$/, '')).filter((v) => VERSION.test(v)).sort().reverse() : []; }
  private static title(file: string): string { try { return String((JSON.parse(readFileSync(file, 'utf8')) as SceneDocument).title); } catch { return 'Unreadable file'; } }

  list(): ProjectInfo[] {
    const folder = join(this.root, 'saved');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((f) => f.endsWith('.scene.json')).map((f) => f.slice(0, -11)).filter((n) => NAME.test(n))
      .map((name) => ({ name, title: Projects.title(this.file(name)), savedAt: statSync(this.file(name)).mtime.toISOString(), versions: this.stamps(name).length }))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }
  has(name: string): boolean { return existsSync(this.file(name)); }
  /** `base` is the hash that the project had when it was opened, null for a new project, undefined to save in any case. */
  save(name: string, document: SceneDocument, base?: string | null): { name: string; hash: string; path: string } {
    const file = this.file(name);
    if (!Array.isArray(document.nodes) || !Array.isArray(document.shots) || !Array.isArray(document.output)) throw fail('project.document', 'this is not a scene document');
    if (existsSync(join(this.root, `${name}.scene.ts`))) throw fail('project.name-taken', `"${name}" is a scene in source`, 'save under another name');
    const text = `${JSON.stringify({ ...document, name }, null, 2)}\n`, there = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (base !== undefined && (there === null ? null : hashOf(there)) !== base) throw fail('project.conflict', base === null ? `there already is a project "${name}"` : `"${name}" was saved from somewhere else after you opened it`, 'save under another name, or open it again');
    if (there !== null && there !== text) {
      mkdirSync(this.shelf(name), { recursive: true });
      let at = Math.round(statSync(file).mtimeMs), kept = '';
      while (existsSync((kept = join(this.shelf(name), `${stampOf(at)}.scene.json`)))) at++;
      copyFileSync(file, kept);
    }
    mkdirSync(join(this.root, 'saved'), { recursive: true });
    if (there !== text) writeFileSync(file, text);
    return { name, hash: hashOf(text), path: `scenes/saved/${name}.scene.json` };
  }
  /** Saves under this name, or under the next free one. Nothing is replaced. */
  add(wanted: string, document: SceneDocument): string {
    const stem = wanted.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project', taken = (n: string): boolean => existsSync(this.file(n)) || existsSync(join(this.root, `${n}.scene.ts`));
    let name = stem;
    for (let i = 2; taken(name); i++) name = `${stem}-${i}`;
    return this.save(name, document, null).name;
  }
  versions(name: string): ProjectVersion[] { this.existing(name); return this.stamps(name).map((version) => ({ version, title: Projects.title(join(this.shelf(name), `${version}.scene.json`)), savedAt: timeOf(version) })); }
  /** The hash always belongs to the current file, so that an old version can be saved over it. */
  read(name: string, version?: string): { document: SceneDocument; hash: string } {
    const file = this.existing(name);
    if (version !== undefined && !this.stamps(name).includes(version)) throw fail('project.version', `"${name}" has no version ${version}`);
    const now = readFileSync(file, 'utf8');
    return { document: JSON.parse(version === undefined ? now : readFileSync(join(this.shelf(name), `${version}.scene.json`), 'utf8')) as SceneDocument, hash: hashOf(now) };
  }
  /** Moves the project aside. Its versions stay where they are. */
  remove(name: string): { movedTo: string } {
    const from = this.existing(name), folder = join(this.root, 'saved/.removed'), kept = `${name}-${stampOf(Date.now())}.scene.json`;
    mkdirSync(folder, { recursive: true });
    if (existsSync(join(folder, kept))) throw fail('project.removed', `an earlier "${name}" is already there`, 'try again');
    renameSync(from, join(folder, kept));
    return { movedTo: `scenes/saved/.removed/${kept}` };
  }
}
