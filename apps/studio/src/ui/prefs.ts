import type { LiveQuality } from '@genesis/runtime';

/** Choices of the person that every new window of this browser begins with. The host does not need them, so they stay here. */
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* It holds for this window then. */ } };
const flag = (key: string, usual: boolean): { get: () => boolean; set: (on: boolean) => void } => ({ get: () => (read(key) ?? (usual ? 'on' : 'off')) === 'on', set: (on) => write(key, on ? 'on' : 'off') });

/** Paths per pixel after which a resting picture is good enough. Fewer keep the graphics card cooler. */
export const REST_SAMPLES = [64, 256, 1024] as const;
export const refinePref = flag('genesis.refine', true), handlesPref = flag('genesis.handles', false), guidesPref = flag('genesis.guides', false);
/** Lowers the resolution of a heavy scene while it plays. */
export const smoothPref = flag('genesis.smooth', true);
export const startPagePref = flag('genesis.start-page', true);
/** How much of the graphics card a window may use. */
export const qualityPref = {
  get: (): LiveQuality => { const q = read('genesis.quality'); return q === 'light' || q === 'full' ? q : 'balanced'; },
  set: (q: LiveQuality): void => write('genesis.quality', q),
};
/** Null until the person chooses. The quality says how many then. */
export const samplesPref = {
  get: (): number | null => { const n = Number(read('genesis.rest-samples')); return (REST_SAMPLES as readonly number[]).includes(n) ? n : null; },
  set: (n: number): void => write('genesis.rest-samples', String(n)),
};
