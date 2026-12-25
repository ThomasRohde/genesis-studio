import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Settings } from '../../../packages/agent/src/settings.ts';
import { carry, noteOf, searches } from '../src/wish.ts';

let data = '', file = '';
beforeEach(() => { data = mkdtempSync(join(tmpdir(), 'genesis-wish-')); mkdirSync(join(data, 'state')); file = join(data, 'state/settings.json'); });
afterEach(() => rmSync(data, { recursive: true, force: true }));
const host = (): Settings => new Settings(file, () => undefined);

it('the app searches for updates as the view App settings says', () => {
  expect(searches(data)).toBe(true);
  host().set({}, false); expect(searches(data)).toBe(false);
  host().set({ film: false }); expect(searches(data)).toBe(false);
  host().set({}, true); expect(searches(data)).toBe(true);
  writeFileSync(file, '{"agents":{}}'); expect(searches(data)).toBe(true);
  for (const bad of ['', '{', '[]', 'null', '{"updates":"yes"}']) { writeFileSync(file, bad); expect(searches(data), bad).toBe(false); }
});
it('a choice from the menu of 0.1.0 moves over once, and changes nothing else', () => {
  host().set({ code: false }); const { updates, ...agents } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>; expect(updates).toBe(true); writeFileSync(file, JSON.stringify(agents));
  writeFileSync(noteOf(data), '{"check":false,"skip":"0.2.0"}'); carry(data);
  expect(host().view()).toMatchObject({ updates: false, agents: { code: false, film: true } });
  expect(JSON.parse(readFileSync(noteOf(data), 'utf8'))).toEqual({ skip: '0.2.0' });
  host().set({}, true); carry(data); expect(searches(data)).toBe(true);
});
it('without an old choice nothing is written', () => { carry(data); writeFileSync(noteOf(data), '{"skip":"0.2.0"}'); carry(data); expect(existsSync(file)).toBe(false); });
