import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sandbox } from '../../../tools/lab.ts';
import whole from '../../../scenes/perpetual-machine.scene.ts';
import { findValues, replaceValue } from '../src/sound-text.ts';
import { sameSecret } from '../src/windows.ts';

/** The same machine in a quarter of the time, so that measuring takes less. The rules do not depend on the length. */
const quick = (s: typeof whole): typeof whole => ({ ...s, duration: s.duration / 4, shots: s.shots?.map((x) => ({ ...x, start: x.start / 4, end: x.end / 4 })), tracks: s.tracks?.map((t) => ({ ...t, keys: t.keys.map((k) => ({ ...k, t: k.t / 4 })) })) }) as typeof whole;
const TEETH = 'scenes/sound/perpetual-machine/gear-teeth.ts', BODIES = 'scenes/sound/perpetual-machine/bodies.ts', S = { scene: 'perpetual-machine' };

describe('numbers in sound code', () => {
  it('are found by their place, whatever stands around them', () => {
    const text = `// hardness: 9\nexport const a = defineStrike({\n  id: 'a', on: ['x.y'], values: { hardness: 0.5, level: -1, uneven: half },\n});\nother({ id: 'b', values: { level: 3 } });\n`, f = findValues('x.ts', text);
    expect(f.parts).toEqual([{ id: 'a', path: 'x.ts', family: 'strike', line: 2 }]);
    expect(f.values.map((v) => [v.id, v.value, v.line, v.column, v.endColumn])).toEqual([['a.hardness', 0.5, 3, 45, 48], ['a.level', -1, 3, 57, 59]]);
    expect(replaceValue(text, f.values[0], 0.1 + 0.2)).toBe(text.replace('hardness: 0.5', 'hardness: 0.3'));
  });
  it('are not guessed in a file that does not parse', () => { expect(() => findValues('x.ts', 'defineBody({')).toThrow(/does not parse/); });
});
describe('tickets', () => { it('compare whole texts only', () => { expect([sameSecret('ab', 'ab'), sameSecret('a', 'ab'), sameSecret('', 'ab'), sameSecret(undefined, 'ab')]).toEqual([true, false, false, false]); }); });

/** A real host in a disposable copy of the project. Its browser is a program that ends at once, so nothing touches the GPU. */
describe('the rules between a person and an agent', () => {
  type Reply = { ok: boolean; result: never; diagnostics: { code: string; message: string; hint?: string }[] };
  type State = { status: string; steps: { state: string; before?: { brightness: number }; after?: { brightness: number } }[]; held: Record<string, { value: number }>; values: { id: string; value: number }[]; conflicts: unknown[]; outside: string[]; notes: { answer?: string }[]; verdict: string | null; round: boolean; goalMet: { met: boolean } | null };
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, log = '';
  const windows: { ws: WebSocket; ticket: string; events: string[] }[] = [];
  const call = async (method: string, params: object, ticket?: string): Promise<Reply> => (await (await fetch(`http://127.0.0.1:${at.port}/genesis/rpc`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${at.token}`, ...(ticket === undefined ? {} : { 'x-genesis-window': ticket }) }, body: JSON.stringify({ method, params }) })).json()) as Reply;
  const agent = (m: string, p: object = {}): Promise<Reply> => call(`sound.${m}`, { ...S, ...p }), person = (m: string, p: object = {}): Promise<Reply> => call(`sound.${m}`, { ...S, ...p }, windows.at(-1)!.ticket);
  const refused = async (r: Promise<Reply>): Promise<string> => { const x = await r; return x.ok ? 'accepted' : x.diagnostics[0].code; };
  const good = async <T = never>(r: Promise<Reply>): Promise<T> => { const x = await r; if (!x.ok) throw new Error(JSON.stringify(x.diagnostics)); return x.result as T; };
  const state = (): Promise<State> => good<State>(agent('state')), text = (path: string): string => readFileSync(join(box.dir, path), 'utf8');
  const value = async (id: string): Promise<number | undefined> => (await state()).values.find((v) => v.id === id)?.value;
  const openWindow = async (): Promise<(typeof windows)[number]> => {
    const ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=studio&token=${at.token}`, { origin: `http://127.0.0.1:${at.port}` }), events: string[] = [];
    const ticket = await new Promise<string>((done, no) => {
      ws.on('error', no); ws.on('open', () => ws.send(JSON.stringify({ ready: {} })));
      ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as { event?: string; data?: string; id?: string; method?: string }; if (m.event === 'ticket') done(m.data!); else if (m.event) events.push(`${m.event} ${m.data}`); else if (m.method === 'scene.get') ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result: quick(whole) } })); else if (m.method === 'page.standing') ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result: { document: quick(whole), project: null, clean: null, unsaved: false } } })); });
    });
    const w = { ws, ticket, events };
    windows.push(w);
    return w;
  };
  beforeAll(async () => {
    box = sandbox();
    const path = join(box.dir, 'scenes/perpetual-machine.scene.ts');
    // The soundtrack is somebody's work and changes. These rules start from numbers of their own.
    const from = (path: string, id: string, name: string, to: number): void => writeFileSync(join(box.dir, path), text(path).replace(new RegExp(`(id: '${id}'[^}]*?\\b${name}: )[\\d.]+`), `$1${to}`));
    from(TEETH, 'teeth', 'hardness', 0.8); from(BODIES, 'plate', 'ring', 0.12); from(BODIES, 'bars', 'ring', 2.4);
    writeFileSync(join(box.dir, 'scenes/whole.ts'), readFileSync(path)); writeFileSync(path, `// @ts-nocheck\nimport whole from './whole.ts';\nexport default (${quick})(whole);\n`);
    const file = join(box.dir, '.genesis/sound-test/host.json');
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'sound-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', SOUND_SECRET: 'x' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    await openWindow();
  }, 120_000);
  afterAll(async () => { for (const w of windows) w.ws.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); }, 60_000);

  it('tell a window from an agent, and end with the connection', async () => {
    expect(await refused(agent('pause', { on: true }))).toBe('command.person');
    const old = windows.at(-1)!, text0 = text(TEETH), base = await good<{ hash: string }>(call('source.read', { path: TEETH }));
    const save = (path: string, body: string, hash: string | null, ticket?: string): Promise<Reply> => call('source.write', { path, text: body, base: hash }, ticket);
    expect(await refused(save(TEETH, text0, base.hash))).toBe('source.sound');
    expect(await refused(save(TEETH, text0, base.hash, 'x'.repeat(64)))).toBe('source.sound');
    expect(await refused(save(TEETH, `${text0}// seen\n`, base.hash, old.ticket))).toBe('accepted');
    old.ws.close(); await new Promise((r) => setTimeout(r, 200));
    const now = await openWindow(), hash = (await good<{ hash: string }>(call('source.read', { path: TEETH }))).hash;
    expect(now.ticket).not.toBe(old.ticket);
    expect(await refused(save(TEETH, text0, hash, old.ticket))).toBe('source.sound');
    expect(await refused(save(TEETH, text0, hash, now.ticket))).toBe('accepted');
    // Other files keep their rule for both, and the sound package is for reading.
    const other = 'scenes/calibration.scene.ts', o = await good<{ hash: string; text: string }>(call('source.read', { path: other }));
    expect([await refused(save(other, o.text, o.hash)), await refused(save(other, o.text, o.hash, now.ticket))]).toEqual(['accepted', 'accepted']);
    for (const t of [undefined, now.ticket]) expect(await refused(save('packages/sound/src/plan.ts', 'x', null, t))).toBe('source.outside');
    const files = JSON.stringify(await good(call('source.read', { path: 'packages/sound/src/plan.ts' })));
    expect(files.includes('"writable":false')).toBe(true);
    for (const w of windows) expect(log.includes(w.ticket)).toBe(false);
  }, 60_000);

  it('a round: a change is measured, a held value and a pause stop the agent, and only the person decides', async () => {
    expect(await refused(agent('set', { id: 'teeth.hardness', to: 0.6, why: 'too sharp' }))).toBe('sound.round');
    await good(agent('begin', { task: 'Make the gear teeth softer', goal: { measure: 'brightness', sound: 'teeth', max: 1500 } }));
    const before = text(TEETH);
    await good(agent('work', { part: 'teeth', says: 'Listening for the hard edge' }));
    const first = await good<{ step: State['steps'][number]; goalMet: { met: boolean } }>(agent('set', { id: 'teeth.hardness', to: 0.45, why: 'A softer touch wakes fewer high partials' }));
    expect(first.step.after!.brightness).toBeLessThan(first.step.before!.brightness); expect(text(TEETH)).toContain('hardness: 0.45');
    expect(await refused(agent('set', { id: 'teeth.hardness', to: 7, why: 'out of range' }))).toBe('sound.range');

    // The window shows the old number. Nothing is written over what it does not know.
    expect(await refused(person('hold', { id: 'teeth.hardness', from: 0.8, to: 0.5 }))).toBe('sound.conflict');
    await good(person('hold', { id: 'teeth.hardness', from: 0.45, to: 0.5 }));
    expect(await refused(agent('set', { id: 'teeth.hardness', to: 0.3, why: 'still too sharp' }))).toBe('sound.held');
    const now = await good<{ text: string; hash: string }>(call('source.read', { path: TEETH }));
    for (const t of [now.text.replace('0.5', '0.2'), now.text.replace('hardness: 0.5', 'hardness: 1 / 4')]) expect(await refused(agent('write', { path: TEETH, text: t, base: now.hash, why: 'around the hold' }))).toBe('sound.held');
    expect(await refused(agent('write', { path: 'scenes/perpetual-machine.scene.ts', text: '', base: null, why: 'not sound' }))).toBe('sound.path');
    expect(await refused(agent('write', { path: TEETH, text: now.text.replace("title: 'Gear teeth'", 'title: 5'), base: now.hash, why: 'wrong type' }))).toBe('TS2322');
    expect(text(TEETH)).toBe(now.text);
    // Sound code that does not run is taken back.
    const broken = now.text.replace('body: plate,', "body: plate, play: () => { throw new Error('no'); },");
    expect((await agent('write', { path: TEETH, text: broken, base: now.hash, why: 'a rule of its own' })).ok).toBe(false);
    expect(text(TEETH)).toBe(now.text); expect((await state()).steps.at(-1)!.state).toBe('failed');

    const waits = good<{ happened: string[]; paused: boolean; openNotes: { note: number }[] }>(agent('wait', { since: (await state() as unknown as { news: number }).news, seconds: 20 }));
    await new Promise((r) => setTimeout(r, 200)); await good(person('pause', { on: true }));
    expect((await waits).happened).toEqual(['The person paused you.']);
    for (const p of [agent('set', { id: 'plate.ring', to: 0.05, why: 'shorter' }), agent('undo', { step: 1, why: 'not good' }), agent('listen', { says: 'done' })]) expect(await refused(p)).toBe('sound.paused');
    await good(person('note', { part: 'teeth', text: 'Keep a little metal' }));
    const heard = await good<{ openNotes: { note: number; text: string }[] }>(agent('wait', { since: 0, seconds: 0 }));
    expect(heard.openNotes).toMatchObject([{ text: 'Keep a little metal' }]);
    await good(agent('answer', { note: heard.openNotes[0].note, text: 'I leave the second partial alone' }));
    await good(person('pause', { on: false }));

    await good(agent('set', { id: 'plate.ring', to: 0.05, why: 'A shorter ring sounds smaller' }));
    await good(agent('undo', { step: 3, why: 'It sounds like plastic in the numbers' }));
    expect(await value('plate.ring')).toBe(0.12);
    await good(agent('listen', { says: 'The teeth are softer' }));
    expect(await state()).toMatchObject({ status: 'review', round: true, began: expect.any(Number), was: expect.arrayContaining([{ id: 'teeth.hardness', value: 0.8, text: '0.8' }]), changed: [{ path: TEETH }], held: { 'teeth.hardness': { value: 0.5 } }, steps: [{ state: 'done' }, { state: 'failed' }, { state: 'rejected' }], conflicts: [], outside: [] });
    expect(await refused(agent('decide', { keep: true }))).toBe('command.person');

    // Somebody writes the file without any command. It cannot be prevented, so it shows.
    writeFileSync(join(box.dir, TEETH), text(TEETH).replace('hardness: 0.5', 'hardness: 0.1'));
    expect(await state()).toMatchObject({ conflicts: [{ id: 'teeth.hardness', held: 0.5, now: 0.1 }], outside: [TEETH] });
    expect(await refused(person('decide', { keep: false }))).toBe('sound.outside');
    writeFileSync(join(box.dir, TEETH), text(TEETH).replace('hardness: 0.1', 'hardness: 0.5'));
    await good(person('decide', { keep: false }));
    // The agent's work is gone. What the person set stays, until they put it back.
    expect(text(TEETH)).toBe(before.replace('hardness: 0.8', 'hardness: 0.5'));
    expect(await good(agent('wait', { since: 0, seconds: 0 }))).toMatchObject({ verdict: 'undone' });
    await good(person('release', { id: 'teeth.hardness', back: true }));
    expect(await state()).toMatchObject({ held: {}, round: false });
    expect(windows.at(-1)!.events).toContain('sound perpetual-machine');
  }, 120_000);

  it('writes the same WAV each time, and the state before the round', async () => {
    await good(agent('begin', { task: 'Shorter bars' }));
    const a = await good<{ path: string }>(agent('render', { out: 'out/a.wav' }));
    await good(agent('set', { id: 'bars.ring', to: 1, why: 'less wash' }));
    await good(agent('render', { out: 'out/b.wav', before: true })); await good(agent('render', { out: 'out/c.wav' }));
    await good(agent('render', { out: 'out/d.wav', film: 'perpetual-machine-vertical' })); expect(await refused(agent('render', { film: 'nothing' }))).toBe('scene.unknown');
    const [x, y, z, tall] = ['a', 'b', 'c', 'd'].map((n) => readFileSync(join(box.dir, `out/${n}.wav`)));
    expect(a.path).toBe('out/a.wav'); expect(x.length).toBe(44 + 6 * 48000 * 6); expect(x.equals(y)).toBe(true); expect(x.equals(z)).toBe(false); expect(tall.length).toBe(x.length); expect(tall.equals(z)).toBe(false);
    await good(person('decide', { keep: true })); expect(await value('bars.ring')).toBe(1);
  }, 180_000);

  it('gives sound code no files, no network, no programs and no secrets', async () => {
    const path = join(box.dir, BODIES), old = text(BODIES), tries = {
      write: "(await import('node:fs')).writeFileSync('x.txt', '')", secret: "(await import('node:fs')).readFileSync('.genesis/sound-test/host.json')",
      program: "(await import('node:child_process')).spawnSync('node')", net: `await fetch('http://127.0.0.1:${at.port}/')`,
    }, seen: Record<string, string> = {};
    for (const [name, code] of Object.entries(tries)) {
      writeFileSync(path, `${old}\nlet how = 'allowed';\ntry { ${code}; } catch (e) { const x = e as { code?: string; cause?: { code?: string } }; how = x.code ?? x.cause?.code ?? String(e); }\nthrow (how + ' secret ' + process.env['SOUND_SECRET']);\n`);
      const r = await agent('measure'); seen[name] = r.ok ? 'ran' : r.diagnostics[0].message;
    }
    writeFileSync(path, old);
    expect(seen).toEqual(Object.fromEntries(Object.keys(tries).map((k) => [k, 'ERR_ACCESS_DENIED secret undefined'])));
  }, 60_000);
});
