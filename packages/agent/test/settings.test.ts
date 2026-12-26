import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commands } from '../src/protocol.ts';
import { PERMISSIONS, type SettingsView } from '../src/settings-commands.ts';
import { FREE, needsOf, parseSettings, Settings } from '../src/settings.ts';
import { plain, plainWords } from '../src/words.ts';

describe('what agents may do', () => {
  let dir: string, file: string, heard: SettingsView[];
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'genesis-settings-')); file = join(dir, 'settings.json'); heard = []; });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const open = (): Settings => new Settings(file, (v) => heard.push(v)), code = (f: () => unknown): string => { try { f(); return 'allowed'; } catch (e) { return (e as { diagnostics: { code: string }[] }).diagnostics[0].code; } };

  it('is everything while there is no file', () => {
    const s = open();
    expect(s.view()).toEqual({ agents: Object.fromEntries(Object.keys(PERMISSIONS).map((p) => [p, true])), updates: true, ask: false, problem: null });
  });
  it('keeps a choice for the next start, and a switch that the file does not know is on', () => {
    open().set({ code: false });
    expect([open().allows('code'), open().allows('change')]).toEqual([false, true]);
    writeFileSync(file, '{"agents":{"film":false},"later":1}');
    expect([open().allows('film'), open().allows('code')]).toEqual([false, true]);
  });
  it('keeps the search for updates apart from what agents may do', () => {
    open().set({}, false); open().set({ code: false });
    expect(open().view()).toMatchObject({ updates: false, agents: { code: false, film: true } });
    expect(open().set({}, true)).toMatchObject({ updates: true, agents: { code: false } });
    expect('by' in commands['settings.set'] && commands['settings.set'].by).toBe('person');
    // Only on or off. Where an update comes from and which key it needs stand in the program.
    for (const bad of [{ updates: 'https://example.org' }, { updates: { from: 'x' } }, { key: 'x' }]) expect(commands['settings.set'].input.safeParse(bad).success).toBe(false);
  });
  it('never opens anything because the file is damaged', () => {
    for (const bad of ['', '{', '[]', 'null', '{"agents":[]}', '{"agents":{"code":"no"}}', '{"agents":{"code":null}}', '{"updates":"no"}']) {
      expect(parseSettings(bad), bad).toBeNull();
      writeFileSync(file, bad); const s = open();
      expect([code(() => s.check(['look'])), s.view().problem !== null], bad).toEqual(['agent.permission', true]);
      s.set({ look: true });
      expect([s.allows('look'), s.allows('code'), s.view().problem], bad).toEqual([true, false, null]);
    }
  });
  it('keeps the last good settings when the file breaks later, and tells the windows', () => {
    const s = open(); s.set({ code: false }); heard.length = 0;
    writeFileSync(file, '{"agents":');
    expect([code(() => s.check(['code'])), code(() => s.check(['change']))]).toEqual(['agent.permission', 'allowed']);
    expect(heard).toHaveLength(1); expect(heard[0].problem).toContain('damaged');
    s.set({ code: true }); expect(JSON.parse(readFileSync(file, 'utf8')).agents.code).toBe(true); expect(heard.at(-1)?.problem).toBeNull();
  });
  it('hears a change by another host', () => { const a = open(), b = open(); a.set({ film: false }); expect(b.allows('film')).toBe(false); expect(heard).toHaveLength(2); });
  it('has decided about every command that an agent can call', () => {
    const open_ = Object.entries(commands).filter(([, c]) => !('by' in c)).map(([n]) => n), undecided = open_.filter((n) => needsOf(n, {}).length === 0 && !FREE.includes(n));
    expect(undecided).toEqual([]);
    expect(FREE.filter((n) => !open_.includes(n) || needsOf(n, {}).length > 0)).toEqual([]);
    // Whatever replaces something of the person needs a switch.
    expect(Object.entries(commands).filter(([n, c]) => 'destroys' in c && needsOf(n, {}).length === 0)).toEqual([]);
  });
  it('reserves cache management and recovery of a cut for a studio window', () => {
    for (const op of ['renders.storage', 'renders.clear', 'renders.recover'] as const) {
      expect(commands[op].by).toBe('person');
      expect(FREE).not.toContain(op);
    }
    expect(commands['renders.clear'].destroys).toBe(true);
    expect(needsOf('renders.clear', {})).toContain('film');
  });
  it('asks for more when the call does more', () => {
    expect([needsOf('studio.look', {}), needsOf('studio.look', { picture: true }), needsOf('scene.use', {}), needsOf('scene.use', { bring: true })]).toEqual([['look'], ['look', 'picture'], [], ['change']]);
  });
});

describe('words from a window', () => {
  const root = 'C:\\Work\\my (new) studio';
  it('lose the folders of this computer', () => {
    expect(plainWords('C:\\Work\\my (new) studio\\packages\\a.ts: no', root, [])).toBe('packages\\a.ts: no');
    expect(plainWords('at file:///c:/work/my (new) studio/packages/a.ts:3', root, [])).toBe('at packages/a.ts:3');
    expect(plainWords('open D:\\Someone\\private\\b.txt failed', root, [])).toBe('open …/b.txt failed');
    expect(plainWords('open /home/someone/x/b.txt failed', '/srv/studio', [])).toBe('open …/b.txt failed');
    expect(plainWords('ratio 16:9 and and/or a/b', root, [])).toBe('ratio 16:9 and and/or a/b');
  });
  it('lose secrets, hidden characters and their endless tail', () => {
    expect(plainWords('see #abc123 \u202eback\u0000', root, ['abc123'])).toBe('see #… \u0020back ');
    expect(plainWords('x'.repeat(5000), root, []).length).toBeLessThan(700);
    expect(plain({ a: ['C:/Work/my (new) studio/b', 3, null], c: { d: true } }, root, [])).toEqual({ a: ['b', 3, null], c: { d: true } });
  });
});
