import { packFiles, unpackFiles } from '@genesis/agent/model-files';
import { isShallow, scene } from '@genesis/agent/scene-data';
import { editSchema } from '@genesis/agent/edit-schema';
import { validateDocument } from '@genesis/runtime';
import type { GeneratorRegistry, SceneDocument } from '@genesis/sdk';
import type { Session } from '../../ui/session.ts';

// A browser copy is a data-only desktop scene. Never evaluate code or fetch missing parts from a file.
const FILE = 'genesis-project-1.json', PREFIX = 'genesis.pages.copy.', TAB = 'genesis.pages.draft';
export const LIMIT = 2 << 20;
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const invalid = 'This file does not describe a complete Genesis scene.';

export function checkScene(data: unknown, registry: GeneratorRegistry): SceneDocument {
  if (!isShallow(data)) throw new Error(invalid);
  const parsed = scene.safeParse(data);
  if (!parsed.success) throw new Error(invalid);
  const d = parsed.data as unknown as SceneDocument;
  if (!d.name || !number(d.seed) || !number(d.fps) || !number(d.duration) || !number(d.shutter) || !number(d.metresPerUnit)
    || typeof d.loop !== 'boolean' || !d.grade || ![d.grade.exposure, d.grade.contrast, d.grade.saturation, d.grade.temperature, d.grade.bloom, d.grade.vignette, d.grade.grain].every(number)
    || !editSchema.safeParse({ op: 'set-grade', value: d.grade }).success || d.duration * d.fps < 1
    || (d.aspect !== undefined && !Array.isArray(d.aspect)) || d.nodes.some((n) => (n.enabled !== undefined && typeof n.enabled !== 'boolean') || (n.seed !== undefined && !number(n.seed)))
    || d.tracks?.some((t) => !editSchema.safeParse({ op: 'set-track', value: t }).success)
    || d.shots.some((shot) => !shot.id) || new Set(d.shots.map((s) => s.id)).size !== d.shots.length) throw new Error(invalid);
  if (d.nodes.some((n) => n.generator.split('@')[0] === 'model.imported')) throw new Error('Open scenes with imported models in the desktop app.');
  const trouble = validateDocument(d, registry).find((p) => p.severity === 'error');
  if (trouble) throw new Error(trouble.message);
  return d;
}

export function asFile(d: SceneDocument): Uint8Array<ArrayBuffer> {
  const bytes = packFiles([{ name: FILE, bytes: new TextEncoder().encode(JSON.stringify(d)) }]);
  if (bytes.length > LIMIT) throw new Error('The scene exceeds the 2 MB browser project limit.');
  return bytes;
}
export function fromFile(bytes: Uint8Array, registry: GeneratorRegistry): SceneDocument {
  if (bytes.length > LIMIT) throw new Error('Open projects larger than 2 MB in the desktop app.');
  const files = unpackFiles(bytes);
  if (!files) throw new Error(invalid);
  if (files.length !== 1 || files[0].name !== FILE) throw new Error('Open films and projects with extra code, models or recordings in the desktop app. The web edition opens single scenes.');
  let data: unknown;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files[0].bytes)); }
  catch { throw new Error(invalid); }
  return checkScene(data, registry);
}

export interface Copy { key: string; label: string; at: number }
export function copyStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}
export function copies(store: Storage): Copy[] {
  const list: Copy[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    try {
      const row = JSON.parse(store.getItem(key)!) as Copy;
      if (typeof row.label === 'string' && number(row.at)) list.push({ key, label: row.label, at: row.at });
    } catch { /* One damaged entry cannot hide the others. */ }
  }
  return list.sort((a, b) => b.at - a.at);
}
/** Each save has a new identity. A second tab or a second choice of the same name cannot overwrite work. */
export function saveCopy(store: Storage, label: string, document: SceneDocument): void {
  if (!label.trim()) throw new Error('Name this copy first.');
  asFile(document);
  const row = { at: Date.now(), label: label.trim().slice(0, 100), document };
  try { store.setItem(PREFIX + crypto.randomUUID(), JSON.stringify(row)); }
  catch { throw new Error('The browser could not store this copy. Download the project or make room in Scenes.'); }
}
export function readCopy(store: Storage, key: string, registry: GeneratorRegistry): SceneDocument {
  const raw = key.startsWith(PREFIX) && store.getItem(key);
  if (!raw) throw new Error('This copy is no longer in this browser.');
  return checkScene(JSON.parse(raw).document, registry);
}

export function show(s: Session, document: SceneDocument, time = 0, clean: SceneDocument | null = document): void {
  s.restore({ document, clean, project: null, unsaved: clean !== document });
  s.seek(time);
  s.set({ selected: document.shots[0].camera.node });
}

/** Keep the actual scene across a reload, including a named copy that shares a built-in scene's id. */
export function recover(s: Session): void {
  try {
    const text = sessionStorage.getItem(TAB);
    if (text) {
      const { document, time, unsaved } = JSON.parse(text), d = checkScene(document, s.engine.registry);
      show(s, d, number(time) ? time : 0, unsaved ? null : d);
    }
  } catch { s.tell({ text: 'Could not restore the last tab. Open a copy from Scenes or download your work with Save.' }); }
  const keep = (): void => {
    try { sessionStorage.setItem(TAB, JSON.stringify({ document: s.document, time: s.time, unsaved: s.unsaved })); }
    catch { try { sessionStorage.removeItem(TAB); } catch { /* storage disabled */ } }
  };
  let before = s.document, saved = s.clean, timer = 0;
  s.subscribe(() => {
    if (before === s.document && saved === s.clean) return;
    before = s.document; saved = s.clean;
    clearTimeout(timer);
    timer = window.setTimeout(keep, 300);
  });
  window.addEventListener('pagehide', keep);
  window.addEventListener('beforeunload', (e) => { if (s.unsaved) e.preventDefault(); });
}
