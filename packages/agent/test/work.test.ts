import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyEdit } from '@genesis/runtime';
import { defineScene, GenesisError, ref, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { backEdits, changesOf, changeText, overtaken, placeName, plainEdits, same } from '../src/work-changes.ts';
import { WorkDesk, type EditStep, type Start } from '../src/work.ts';

const scene = (): SceneDocument => defineScene({
  name: 'desk', title: 'Desk', seed: 1, duration: 4, fps: 24, loop: true,
  nodes: [
    { id: 'light', label: 'Key light', generator: 'lighting.product-studio@1', params: { key: 12 } },
    { id: 'gear', generator: 'mechanics.gear@1', params: { teeth: 24, width: 3 }, enabled: false },
    { id: 'cam', generator: 'camera.orbit@1' },
  ],
  output: [ref('light', 'scene'), ref('gear', 'scene')], shots: [{ id: 'main', start: 0, end: 4, camera: ref('cam', 'camera') }],
  tracks: [{ node: 'cam', param: 'azimuth', keys: [{ t: 0, value: 0 }, { t: 4, value: 90 }] }],
});
const after = (d: SceneDocument, edits: readonly SceneEdit[]): SceneDocument => plainEdits(edits).reduce(applyEdit, d);

describe('what differs between two scenes', () => {
  const steps: [string, SceneEdit[]][] = [
    ['a value', [{ op: 'set-param', node: 'gear', param: 'teeth', value: 30 }]],
    ['a value that had no number before', [{ op: 'set-param', node: 'cam', param: 'distance', value: 5 }]],
    ['a value that goes back to the usual one', [{ op: 'reset-param', node: 'light', param: 'key' }]],
    ['new keys', [{ op: 'set-track', value: { node: 'light', param: 'key', keys: [{ t: 0, value: 3 }] } }]],
    ['keys that go', [{ op: 'remove-track', node: 'cam', param: 'azimuth' }]],
    ['a new node with shot, output and keys', [{ op: 'add-node', value: { id: 'eye', generator: 'camera.orbit@1', params: { distance: 9 } } }, { op: 'set-shots', value: [{ id: 'main', start: 0, end: 4, camera: ref('eye', 'camera') }] }, { op: 'set-track', value: { node: 'eye', param: 'distance', keys: [{ t: 0, value: 3 }] } }, { op: 'remove-node', node: 'cam' }]],
    ['a node that goes with its keys', [{ op: 'remove-node', node: 'gear' }]],
    ['name, switch and seed of a node', [{ op: 'update-node', node: 'gear', value: { label: 'Large gear', enabled: true, seed: 4 } }]],
    ['the picture and the scene', [{ op: 'set-grade', value: { bloom: 0.2 } }, { op: 'set-scene', value: { fps: 60, description: 'New' } }]],
  ];
  it.each(steps)('goes back: %s', (_name, edits) => {
    const a = scene(), b = after(a, edits), changes = changesOf(a, b);
    expect(changes.length).toBeGreaterThan(0);
    expect(overtaken(b, changes)).toEqual([]);
    expect(changesOf(a, after(b, backEdits(changes)))).toEqual([]);
  });
  it('leaves everything else alone when an older step goes back', () => {
    const a = scene(), b = after(a, steps[0][1]), c = after(b, steps[8][1]);
    expect(changesOf(a, after(c, backEdits(changesOf(a, b)))).map((x) => x.place).sort()).toEqual(['~grade.bloom', '~scene.description', '~scene.fps']);
  });
  it('does not depend on the order of keys, or on a field that is there and undefined', () => {
    expect(same({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1, e: undefined })).toBe(true);
    expect(same([1, 2], [2, 1])).toBe(false);
  });
  it('is said in words', () => {
    const a = scene(), names = (id: string): string | undefined => a.nodes.find((n) => n.id === id)?.label, said = (edits: SceneEdit[]): string[] => changesOf(a, after(a, edits)).map((c) => `${placeName(c.place, names)}: ${changeText(c)}`);
    expect(said(steps[0][1])).toEqual(['gear, teeth: 24 to 30']);
    expect(said(steps[2][1])).toEqual(['Key light, key: 12 to usual value']);
    expect(said(steps[3][1])).toEqual(['Key light, key: animated with 1 key']);
    expect(said([{ op: 'update-node', node: 'gear', value: { enabled: true } }])).toEqual(['gear: shown']);
    const b = after(a, [{ op: 'set-track', value: { node: 'gear', param: 'teeth', keys: [{ t: 0, value: 20 }, { t: 2, value: 30 }] } }]), then = (e: SceneEdit): string[] => changesOf(b, after(b, [e])).map((c) => changeText(c));
    expect(then({ op: 'move-track', node: 'gear', param: 'teeth', by: 4 })).toEqual(['whole animation +4']);
    expect(then({ op: 'set-key', node: 'gear', param: 'teeth', t: 2, value: 34 })).toEqual(['keys changed']);
  });
});

describe('the rules between a person and an agent, for the picture', () => {
  let dir = '', open: SceneDocument, labels: string[] = [], project: Start['project'], desk: WorkDesk;
  const make = (): WorkDesk => new WorkDesk(join(dir, 'work'), {
    scene: async () => ({ document: open, project, clean: null, unsaved: false }), tried: async (_w, e) => after(open, e), edit: async (_w, e, label, author) => { open = after(open, e); labels.push(`${author}: ${label}`); },
    open: async (_w, x) => { open = x.document; project = x.project; }, changed: () => undefined,
  }, dir);
  const agent = (method: string, params: Record<string, unknown>, go: () => unknown = () => undefined, window: string | null = 'w1'): Promise<unknown> => desk.around(method, params, 'a1', window, async () => go());
  const edit = (edits: SceneEdit[], why = 'Because'): Promise<unknown> => agent('scene.edit', { edits, why }, () => { open = after(open, edits); });
  const teeth = (value: number): Promise<unknown> => edit([{ op: 'set-param', node: 'gear', param: 'teeth', value }], `Teeth ${value}`);
  const code = async (p: Promise<unknown>): Promise<string> => { try { await p; return 'accepted'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
  const setting = (node: string, param: string): unknown => open.nodes.find((n) => n.id === node)?.params?.[param];
  const states = (): string[] => desk.view().steps.map((x) => (x.kind === 'edit' ? x.state : x.kind));
  it('captures the review context across a restart and ignores a result from a closed task', async () => {
    await begin();
    const at = desk.view().round!.at;
    const receipt = { program: 'Codex', source: 'film.mp4', frames: true, audio: false, levels: true, start: 4, seconds: 2, at: Date.now() };
    desk.shared(at, receipt);
    expect(make().view().round?.reviews).toEqual([receipt]);
    await desk.decide(true);
    desk.shared(at, receipt);
    const history = make().view('desk');
    expect(history.round).toBeNull();
    expect(history.past.at(-1)?.reviews).toEqual([receipt]);
    expect(make().view('another').past).toHaveLength(0);
  });
  const begin = (words = 'Make it calmer'): Promise<object> => desk.begin({ words }, 'w1');
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'genesis-work-')); open = scene(); labels = []; project = null; desk = make(); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));


  it('keeps decisions and suggestions with the scene after reopening', async () => {
    const name = open.name;
    await begin(); desk.show('Look now', ['Turn it up']); await desk.decide(true);
    desk = make();
    expect(desk.view(name).past[0]).toMatchObject({ scene: name, next: ['Turn it up'] });
    expect(desk.view('elsewhere').past).toEqual([]);
    expect(JSON.stringify(await desk.wait(0, 0))).not.toContain('Make it calmer');
  });
  it('a task of the person reaches an agent that waits, and becomes a round', async () => {
    const waiting = desk.wait(0, 5);
    expect(desk.view().listening).toBe(1);
    desk.ask('Warmer light', { scene: 'desk', node: 'light', time: 1.5 });
    const heard = (await waiting) as { news: number; happened: string[]; tasks: { task: number; text: string }[] };
    expect(heard.happened).toEqual(['Task 1: Warmer light (about light, 1.5 s in desk)']);
    expect(await desk.begin({ task: heard.tasks[0].task }, 'w1')).toMatchObject({ words: 'Warmer light', scene: 'desk', about: { node: 'light' } });
    expect(desk.view()).toMatchObject({ tasks: [], status: 'working', listening: 0 });
    expect(await code(begin())).toBe('work.open');
    expect(await code(desk.begin({ task: 9 }, 'w1'))).toBe('work.task');
  });
  it('a step says what it changed, and goes back alone', async () => {
    await begin(); await teeth(30); await edit([{ op: 'set-grade', value: { bloom: 0.3 } }]);
    expect(desk.view().steps.map((x) => (x as EditStep).changes.map((c) => c.place))).toEqual([['gear.teeth'], ['~grade.bloom']]);
    await desk.takeBack(1, 'you');
    expect([setting('gear', 'teeth'), open.grade.bloom]).toEqual([24, 0.3]);
    expect(states()).toEqual(['undone', 'done']);
    expect(labels).toEqual(['you: Take back: Teeth 30']);
    expect(await code(desk.takeBack(1, 'you'))).toBe('work.step');
  });
  it('a step that something changed afterwards does not go back alone', async () => {
    await begin(); await teeth(30); await teeth(40);
    expect(await code(desk.takeBack(1, 'you'))).toBe('work.later');
    await desk.takeBack(2, 'a1', 'Too many'); await desk.takeBack(1, 'you');
    expect([setting('gear', 'teeth'), ...states()]).toEqual([24, 'undone', 'rejected']);
  });
  it('a pause stops changes and nothing else, also after the host starts again', async () => {
    await begin(); desk.pause(true); desk = make();
    let drawn = 0;
    expect(await code(teeth(30))).toBe('work.paused');
    expect(await code(agent('source.write', { path: 'scenes/x.ts', base: null }))).toBe('work.paused');
    expect(await code(agent('scene.undo', {}))).toBe('work.paused');
    expect(await code(agent('scene.open', { scene: 'other' }, undefined, 'w2'))).toBe('work.paused');
    expect(await code(agent('scene.inspect', {}, () => { drawn++; }))).toBe('accepted');
    expect([setting('gear', 'teeth'), drawn]).toEqual([24, 1]);
    desk.pause(false);
    expect(await code(teeth(30))).toBe('accepted');
  });
  it('follows Save As in this window while preserving the original working values for Undo', async () => {
    await begin(); await teeth(30);
    desk.followSave('w2', open.name, 'wrong');
    expect(desk.place?.scene).toBe(open.name);
    desk.followSave('w1', open.name, 'my-gears');
    open = { ...open, name: 'my-gears' };
    desk = make();
    await teeth(32); await desk.takeBack(2, 'you');
    expect(setting('gear', 'teeth')).toBe(30);
    await desk.decide(false);
    expect([open.name, setting('gear', 'teeth')]).toEqual(['my-gears', 24]);
    expect(desk.view('my-gears').past).toHaveLength(1);
    await begin(); await teeth(38);
    await agent('scene.save', { name: 'agent-save' }, () => { open = { ...open, name: 'agent-save' }; return { step: { name: open.name, before: false } }; });
    await teeth(40); await desk.decide(true);
    expect(desk.view('agent-save').past).toHaveLength(1);
    expect(setting('gear', 'teeth')).toBe(40);
  });
  it('tracks both the node and every parameter across removal, replacement and further edits', async () => {
    const gear = open.nodes[1]!;
    await begin();
    await edit([{ op: 'remove-node', node: 'gear' }]);
    await edit([{ op: 'add-node', value: { ...gear, params: { ...gear.params, teeth: 40 } } }]);
    await teeth(45);
    await edit([{ op: 'add-node', value: { ...gear, id: 'temporary' } }]);
    await edit([{ op: 'set-param', node: 'temporary', param: 'teeth', value: 15 }]);
    await desk.decide(false);
    expect(open.nodes.find((n) => n.id === 'gear')).toEqual(gear);
    expect(open.nodes.some((n) => n.id === 'temporary')).toBe(false);
  });
  it('keeps a new object with a later unreported setting after a restart', async () => {
    await begin(); await edit([{ op: 'add-node', value: { ...open.nodes[1]!, id: 'new' } }]);
    open = after(open, [{ op: 'set-param', node: 'new', param: 'teeth', value: 80 }]);
    desk = make();
    await desk.decide(false);
    expect(setting('new', 'teeth')).toBe(80);
  });
  it('does not undo into another scene or replace newer edits after reopening', async () => {
    await begin(); await teeth(30);
    open = { ...open, name: 'other' };
    expect(await code(teeth(33))).toBe('work.elsewhere');
    expect(await code(desk.decide(false))).toBe('work.elsewhere');
    expect(setting('gear', 'teeth')).toBe(30);
    open = after(scene(), [{ op: 'set-param', node: 'gear', param: 'teeth', value: 44 }, { op: 'set-grade', value: { bloom: 0.8 } }]);
    desk = make();
    await desk.decide(false);
    expect([setting('gear', 'teeth'), open.grade.bloom]).toEqual([44, 0.8]);
  });
  it('a new name keeps the task and what the person holds, also when the name goes back', async () => {
    const rename = (name: string): Promise<unknown> => edit([{ op: 'set-scene', value: { name } }], 'A better name');
    await begin(); await teeth(30);
    desk.mine([{ place: 'gear.width', name: 'Gear, width', now: '3 to 6' }], true, 'w1');
    const wide = (): Promise<unknown> => edit([{ op: 'set-param', node: 'gear', param: 'width', value: 9 }]);
    await rename('calm');
    expect(desk.view().round?.scene).toBe('calm');
    expect(await code(wide())).toBe('work.held');
    await desk.takeBack(2, 'you');
    expect([open.name, desk.view().round?.scene]).toEqual(['desk', 'desk']);
    expect(await code(wide())).toBe('work.held');
    expect(await code(teeth(31))).toBe('accepted');
    await rename('calm');
    await agent('scene.undo', {}, () => { open = { ...open, name: 'desk' }; });
    expect(await code(teeth(32))).toBe('accepted');
    await rename('calm');
    expect(await code(desk.decide(false))).toBe('accepted');
    expect([open.name, setting('gear', 'teeth')]).toEqual(['desk', 24]);
  });
  it('what the person changed is theirs until they release it, and survives "undo all"', async () => {
    await begin(); await edit([{ op: 'set-grade', value: { bloom: 0.3 } }]);
    open = after(open, [{ op: 'set-param', node: 'gear', param: 'teeth', value: 50 }]);
    desk.mine([{ place: 'gear.teeth', name: 'Gear, teeth', now: '24 to 50' }], true, 'w1');
    expect(await code(teeth(30))).toBe('work.held');
    expect(await code(edit([{ op: 'set-track', value: { node: 'gear', param: 'teeth', keys: [{ t: 0, value: 9 }] } }]))).toBe('work.held');
    expect(await code(edit([{ op: 'update-node', node: 'gear', value: { params: { width: 5 } } }]))).toBe('work.held');
    expect(await code(edit([{ op: 'remove-node', node: 'gear' }]))).toBe('work.held');
    expect(await code(edit([{ op: 'set-param', node: 'gear', param: 'width', value: 5 }]))).toBe('accepted');
    expect((await desk.wait(0, 0) as { happened: string[] }).happened.at(-1)).toContain('Gear, teeth');
    await desk.decide(false);
    expect([setting('gear', 'teeth'), setting('gear', 'width'), open.grade.bloom]).toEqual([50, 3, 0.04]);
    expect(desk.view()).toMatchObject({ round: null, held: {}, steps: [], past: [{ verdict: 'undone', steps: 2 }] });
    await begin(); await teeth(30);
    expect(setting('gear', 'teeth')).toBe(30);
  });
  it('a release lets the agent change it again', async () => {
    await begin(); desk.mine([{ place: 'gear.teeth', name: 'Gear, teeth', now: '' }], false, 'w1'); desk.release('gear.teeth');
    expect(await code(teeth(30))).toBe('accepted');
  });
  it('work without a word still becomes a round, and gets its words later', async () => {
    await teeth(30);
    expect(desk.view().round).toMatchObject({ words: null });
    await begin('More teeth');
    expect(desk.view()).toMatchObject({ round: { words: 'More teeth' }, steps: [{ n: 1 }] });
    await desk.decide(false);
    expect(setting('gear', 'teeth')).toBe(24);
  });
  it('nobody watches headless work, so it leaves no trace', async () => {
    await agent('scene.edit', { edits: [] }, () => undefined, null);
    expect(desk.view()).toMatchObject({ round: null, steps: [] });
  });
  it('a round stays in its window', async () => {
    expect(await code(desk.begin({ words: 'Look here' }, null))).toBe('work.window');
    await begin();
    expect(await code(agent('scene.edit', { edits: [] }, undefined, 'w2'))).toBe('accepted');
    desk.mine([{ place: 'gear.teeth', name: 'Gear, teeth', now: '' }], false, 'w2');
    expect(desk.view()).toMatchObject({ steps: [], held: {}, round: { window: 'w1' } });
  });
  it('undo and redo of the agent mark its step', async () => {
    await begin(); await teeth(30);
    const later = open;
    await agent('scene.undo', {}, () => { open = scene(); }); expect(states()).toEqual(['rejected']);
    await agent('scene.redo', {}, () => { open = later; }); expect(states()).toEqual(['done']);
  });
  it('another scene can only go back with the whole round', async () => {
    const other = { ...scene(), name: 'other', title: 'Other' };
    project = { name: 'desk', hash: 'h' }; await begin('Make a new scene'); project = null;
    await agent('scene.create', { document: other }, () => { open = other; });
    expect(await code(desk.takeBack(1, 'you'))).toBe('work.step');
    await teeth(30); await desk.decide(false);
    expect([open.name, setting('gear', 'teeth'), project]).toEqual(['desk', 24, { name: 'desk', hash: 'h' }]);
  });
  it('keeps a small copy of what the agent looked at', async () => {
    writeFileSync(join(dir, 'look.png'), 'png');
    const render = (): Promise<unknown> => agent('render.frame', { time: 2 }, () => ({ path: 'out/a.png', look: 'look.png', width: 960, height: 540 }));
    await render();
    expect(desk.view().steps).toEqual([]);
    await begin(); await render();
    expect(desk.view().steps).toMatchObject([{ kind: 'look', what: 'frame', path: 'out/a.png', time: 2, copy: true }]);
    expect(Buffer.from(desk.look(1).png, 'base64').toString()).toBe('png');
  });
  it('keeps the ideas for what comes next with the round, and begins the next round without them', async () => {
    await begin(); desk.show('Please look', ['Make it slower', 'Make it red']); expect(desk.view().next).toEqual(['Make it slower', 'Make it red']);
    await desk.decide(true); expect(desk.view().past.at(-1)!.next).toEqual(['Make it slower', 'Make it red']);
    await begin(); expect(desk.view().next).toEqual([]);
  });
  it('a note after "look at this" sends the agent on, and an answer closes it', async () => {
    await begin(); desk.show('Please look'); expect(desk.view().status).toBe('review');
    const n = desk.note('Still too bright', null) as { n: number };
    expect(desk.view().status).toBe('working');
    desk.answer(n.n, 'Darker now');
    expect((await desk.wait(0, 0) as { openNotes: unknown[] }).openNotes).toEqual([]);
  });
  it('an unreadable state frees nothing', async () => {
    await begin(); mkdirSync(join(dir, 'work'), { recursive: true }); writeFileSync(join(dir, 'work/state.json'), '{'); desk = make();
    expect(await code(teeth(30))).toBe('work.paused');
  });
});
