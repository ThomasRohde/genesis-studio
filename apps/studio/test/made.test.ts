import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { inPlainWords } from '../src/ui/bring-text.ts';
import { madeIn, partsWith, takeOut, tellAfter } from '../src/ui/made-desk.ts';
import type { Session } from '../src/ui/session.ts';

const file = (path: string, ...generators: string[]): Parameters<typeof takeOut>[1] => ({ path, writable: true, bytes: 1, generators }), DROP = file('packages/library/src/made/drop.ts', 'made.drop');
const scene = (...ids: string[]): SceneDocument => ({ nodes: ids.map((generator, i) => ({ id: `n${i}`, generator, ...(i ? {} : { label: 'The drop' }) })) }) as unknown as SceneDocument;
beforeEach(() => { const kept = new Map<string, string>(); vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }); });
afterEach(() => vi.unstubAllGlobals());
const studio = (document: SceneDocument, call: Session['call']): { s: Session; told: string[] } => { const told: string[] = []; return { s: { document, call, notice: null, tell: (n: { text: string }) => { told.push(n.text); } } as unknown as Session, told }; };

it('lists only code that did not come with the studio', () => {
  expect(madeIn([DROP, file('packages/library/src/made/index.ts'), file('packages/library/src/made.ts'), file('scenes/a.scene.ts')])).toEqual([DROP]);
  expect(partsWith(scene('made.drop@1', 'camera.orbit@1', 'made.drop'), ['made.drop'])).toEqual(['The drop', 'n2']);
});
it('takes code out, and the window begins anew and says so once', async () => {
  const call = vi.fn(async () => ({ movedTo: 'packages/library/.removed/drop.ts.1.txt' })), reload = vi.fn(), { s, told } = studio(scene('camera.orbit@1'), call as Session['call']);
  expect(await takeOut(s, DROP, 'Drop', false, reload)).toBe('gone'); expect(call).toHaveBeenCalledWith('source.remove', { path: DROP.path, anyway: false }); expect(reload).toHaveBeenCalledTimes(1);
  tellAfter(s); tellAfter(s); expect(told).toEqual(['The code of Drop no longer runs in this window. Other open windows keep it until they load again. Its text is kept in packages/library/.removed/drop.ts.1.txt.']);
});
it('leaves the code while the open scene shows it, and names what else needs it', async () => {
  const call = vi.fn(async () => { throw new GenesisError({ severity: 'error', code: 'source.in-use', message: 'gift needs drop.ts', hint: 'take it out of there first' }); }), reload = vi.fn();
  expect(await takeOut(studio(scene('made.drop@1'), call as Session['call']).s, DROP, 'Drop', true, reload)).toMatchObject({ needed: false }); expect(call).not.toHaveBeenCalled();
  expect(await takeOut(studio(scene(), call as Session['call']).s, DROP, 'Drop', false, reload)).toEqual({ text: 'Gift needs drop.ts. Take it out of there first.', needed: true }); expect(reload).not.toHaveBeenCalled();
});
it('says in plain words what a project misses, and leaves other problems alone', () => {
  expect(inPlainWords({ severity: 'error', code: 'generator.unknown', message: 'no generator "made.drop"', path: 'nodes.d.generator' }).message).toBe('This project needs code that is not in your studio: made.drop.');
  const other = { severity: 'error' as const, code: 'generator.unknown', message: 'no generator "geometry.x"' }; expect(inPlainWords(other)).toBe(other);
});
