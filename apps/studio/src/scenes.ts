import { GenesisError, type SceneDocument } from '@genesis/sdk';

const code = import.meta.glob<{ default: SceneDocument }>('../../../scenes/*.scene.ts', { eager: true });
const saved = import.meta.glob<{ default: SceneDocument }>('../../../scenes/saved/*.scene.json', { eager: true });
const all = new Map([...Object.values(code), ...Object.values(saved)].map((m) => [m.default.name, m.default]));

export const listScenes = (): { name: string; title: string; description?: string }[] =>
  [...all.values()].map((d) => ({ name: d.name, title: d.title, ...(d.description ? { description: d.description } : {}) })).sort((a, b) => a.name.localeCompare(b.name));
export function findScene(name: string): SceneDocument {
  const d = all.get(name);
  if (!d) throw new GenesisError({ severity: 'error', code: 'scene.unknown', message: `there is no scene "${name}"`, hint: `scenes: ${[...all.keys()].join(', ')}` });
  return d;
}
