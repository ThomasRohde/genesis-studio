import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAcp, readClaude, readCodex, type Reader } from '../src/launch-read.ts';
import { forStarted, WINDOW_NAME } from '../src/launch.ts';
import { commands } from '../src/protocol.ts';
import { compactActivity, fieldsOf, problemIn, READS_TOOL, Watch, WORDS, type Live } from '../src/work-live.ts';

/** Real streams of the programs, without names, paths and ids. `at` is the time after the start in ms. */
const recorded = (name: string): { at?: number; line: Record<string, any> }[] => readFileSync(join(import.meta.dirname, 'streams', `${name}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { line: Record<string, any> });
beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => { vi.useRealTimers(); });
/** Plays a stream and keeps everything that a window would hear. */
function play(read: Reader, lines: readonly { at?: number; line: Record<string, any> }[], pace = 200): { heard: { at: number; live: Live }[]; watch: Watch } {
  const heard: { at: number; live: Live }[] = [], watch = new Watch('X', (live) => heard.push({ at: Date.now(), live }));
  for (const { at, line } of lines) { vi.advanceTimersByTime(at === undefined ? pace : Math.max(0, at - Date.now())); read(line, watch); }
  vi.advanceTimersByTime(500);
  return { heard, watch };
}
const doing = (l: Live): string[] => l.acts.filter((a) => a.end === null).map((a) => a.text), did = (l: Live): string[] => l.acts.filter((a) => a.end !== null).map((a) => a.text);

describe('Claude', () => {
  it('shows its code while it types, what it reads, and what failed', () => {
    const { heard, watch } = play(readClaude(), recorded('claude')), typed = heard.map((h) => h.live.typing).filter((t) => t?.on);
    expect(typed.length).toBeGreaterThan(20);
    // Each picture of the code goes on from the one before.
    expect(typed[5]!.lines).toBeLessThan(typed.at(-1)!.lines);
    expect(typed.at(-1)!.path).toBe('packages/library/src/made/pebble.ts');
    expect(heard.flatMap((h) => doing(h.live))).toEqual(expect.arrayContaining(['Writing the code of pebble.ts', 'Checking the code of pebble.ts', 'Looking through the generators']));
    const end = watch.view();
    expect(did(end)).toEqual(['Looked through the generators', 'Read how to write a generator', 'Checked the code of pebble.ts', 'Reading what no.such@1 can do']);
    expect(end.acts.find((a) => a.problem)!.problem).toBe('no generator "no.such"');
  });
  it('always has something that goes on', () => { for (const { live } of play(readClaude(), recorded('claude')).heard) expect(doing(live).length).toBeGreaterThan(0); });
  it('says how much it has thought, because it keeps the thoughts to itself', () => {
    const tokens = (n: number) => ({ line: { type: 'system', subtype: 'thinking_tokens', estimated_tokens: n, estimated_tokens_delta: 100 } });
    const { watch } = play(readClaude(), [{ line: { type: 'system', subtype: 'init' } }, tokens(20), tokens(4200)]);
    expect(watch.view().acts.at(-1)).toMatchObject({ kind: 'think', note: 'about 3,150 words so far' });
    // The next thought begins at nothing again.
    watch.run('a', 'mcp__genesis-studio__scene_get', {}); watch.end('a');
    expect(watch.view().acts.at(-1)!.note).toBeUndefined();
  });
  it('says when the service does not answer', () => {
    const { watch } = play(readClaude(), [{ line: { type: 'system', subtype: 'init' } }, { line: { type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10 } }]);
    expect(doing(watch.view())).toEqual(['The service of Claude does not answer. Trying again, 2 of 10']);
  });
});

describe('Antigravity', () => {
  it('shows thoughts, tools and whole files of code', () => {
    const { heard, watch } = play(readAcp(WINDOW_NAME), recorded('antigravity')), now = heard.flatMap((h) => doing(h.live));
    expect(now).toEqual(expect.arrayContaining(['Learning how the tools of the studio work', 'Thinking about the next step', 'Checking for notes', 'Trying the new code of seashell.ts before it goes into the studio', 'Rendering several pictures, to compare them']));
    expect(heard.some((h) => h.live.words?.includes('seashell'))).toBe(true);
    expect(heard.some((h) => h.live.typing?.path.endsWith('seashell.ts'))).toBe(true);
    expect(did(watch.view())).toEqual(expect.arrayContaining(['Wrote the code of seashell.ts', 'Took your task']));
    for (const { live } of heard) expect(doing(live).length).toBeGreaterThan(0);
  });
  it('does not take a tool of another server for one of the studio', () => {
    const { watch } = play(readAcp(WINDOW_NAME), [{ line: { method: 'session/update', params: { update: { sessionUpdate: 'tool_call', toolCallId: 'a', kind: 'execute', status: 'in_progress', rawInput: { ServerName: 'other', ToolName: 'scene_edit', Arguments: { why: 'x' } } } } } }]);
    expect(doing(watch.view())).toEqual(['Using a tool of its own']);
  });
});

/** From the documentation of `codex exec --json`, because the account had no allowance for a recording. */
describe('Codex', () => {
  const tool = (type: string, x: object) => ({ line: { type, item: { id: 'item_1', type: 'mcp_tool_call', server: 'genesis-studio', tool: 'source_write', arguments: { path: 'packages/library/src/made/a.ts', text: 'const a = 1;\n', base: null }, status: 'in_progress', ...x } } });
  it('shows thoughts, tools and failures', () => {
    const { heard, watch } = play(readCodex(), [
      { line: { type: 'thread.started', thread_id: 't' } }, { line: { type: 'turn.started' } }, { line: { type: 'item.completed', item: { id: 'item_0', type: 'reasoning', text: 'A leaf needs veins' } } },
      tool('item.started', {}), tool('item.completed', { status: 'failed', error: { message: 'error [source.trial] a.ts: the shader does not compile\nhint: x' } }),
      tool('item.started', { id: 'item_2' }), tool('item.completed', { id: 'item_2', status: 'completed', result: { content: [{ type: 'text', text: '{}' }] } }),
      { line: { type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'Done.' } } },
    ]);
    expect(heard.some((h) => h.live.words === 'A leaf needs veins')).toBe(true);
    expect(heard.some((h) => h.live.typing?.code === 'const a = 1;\n')).toBe(true);
    expect(watch.view().acts.map((a) => [a.text, a.problem])).toEqual([['The first try of a.ts had a fault, repairing it', 'the shader does not compile'], ['Wrote the code of a.ts', undefined], ['Writing to you', undefined]]);
  });
});

describe('the words', () => {
  it('asks for a person only when the same thing fails again and again', () => {
    const w = new Watch('Codex', () => undefined), fail = (i: number, path: string): void => { w.run(`${path}${i}`, 'source_write', { path, text: '' }); w.end(`${path}${i}`, 'a fault'); };
    for (let i = 0; i < 5; i++) { fail(i, 'a.ts'); fail(i, `b${i}.ts`); }
    const acts = w.view().acts.filter((a) => a.problem); w.close();
    expect(acts.filter((a) => a.stuck).map((a) => a.text)).toEqual(['Try 5 of a.ts had a fault too, repairing it']);
  });
  /** A new command needs its sentence in `WORDS` of work-live.ts. */
  it('exist for every command of a started agent', () => expect(Object.entries(commands).filter(([n, c]) => forStarted(n, c) && !(n in WORDS)).map(([n]) => n)).toEqual([]));
  it('count the same thing in a row once', () => {
    const w = new Watch('X', () => undefined);
    for (const id of ['a', 'b', 'c']) { w.run(id, 'scene_get', {}); w.end(id); }
    expect(w.view().acts[0]).toMatchObject({ text: 'Read the scene', times: 3 });
  });
  it('come from JSON that is not complete', () => {
    const whole = JSON.stringify({ edits: [{ text: 'no' }], path: 'a/b.ts', n: 1, text: 'x = "1";\n// \\ é\u2028' });
    for (let i = 0; i <= whole.length; i++) { const { text = '', path = '' } = fieldsOf(whole.slice(0, i)); expect('x = "1";\n// \\ é\u2028'.startsWith(text)).toBe(true); expect('a/b.ts'.startsWith(path)).toBe(true); }
    expect(fieldsOf(whole)).toEqual({ path: 'a/b.ts', text: 'x = "1";\n// \\ é\u2028' });
  });
  it('say what was wrong without codes', () => {
    expect(problemIn('error [scene.param] nodes.a: "size" goes from 1 to 5\nhint: h')).toBe('"size" goes from 1 to 5');
    expect(problemIn('[{ "severity": "error", "code": "x", "message": "Type \\"a\\" is wrong\\nmore" }]')).toBe('Type "a" is wrong');
    expect(problemIn('{ "message": "error" }')).toBeUndefined();
    expect(problemIn('', true)).toBe('It gave no reason.');
  });
});

describe('how far a tool is', () => {
  it('says how far the start is, and joins what goes on at once', () => {
    const watch = new Watch('X', () => undefined);
    watch.starting('connects it to the studio');
    expect(watch.view().acts).toMatchObject([{ kind: 'start', note: 'connects it to the studio' }]);
    watch.ready(); watch.starting('too late');
    expect(watch.view().acts).toMatchObject([{ kind: 'think' }]);
    expect(watch.view().acts[0].note).toBeUndefined();
    for (const id of ['a', 'b', 'c']) watch.run(id, READS_TOOL, {});
    expect(watch.view().acts).toMatchObject([{ times: 3, end: null }]);
    watch.close();
  });
  it('stands beside the call that it belongs to, and is gone with it', () => {
    const watch = new Watch('X', () => undefined), notes = (): (string | undefined)[] => watch.view().acts.filter((a) => a.end === null).map((a) => a.note);
    watch.run('a', 'render_frame', { time: 1 }); watch.run('b', 'render_frame', { time: 2 });
    watch.step('render.frame', { time: 2, samples: 64 }, '50 %');
    expect(notes()).toEqual([undefined, '50 %']);
    watch.step('source.write', { path: 'a.ts' }, 'checks the types');
    expect(notes()).toEqual([undefined, '50 %']);
    watch.end('b');
    expect(watch.view().acts.find((a) => a.end !== null)!.note).toBeUndefined();
    watch.close();
  });
});

it('says that something was not allowed, and never counts that as a fault', () => {
  const w = new Watch('agent', () => {});
  for (let i = 0; i < 6; i++) { w.run(String(i), 'source_write', { path: 'a.ts', text: '' }); w.end(String(i), problemIn('error [agent.declined] Permission not granted. Continue without this action.')); }
  const acts = w.view().acts.filter((a) => a.end !== null); w.close();
  expect(acts.every((a) => a.skipped && !a.stuck && !a.text.includes('fault'))).toBe(true);
  expect(compactActivity(acts)).toHaveLength(6);
});

it('groups adjacent inspections without hiding failures or decisions', () => {
  const watch = new Watch('agent', () => {});
  for (const [i, command] of ['scene_get', 'project_list', 'source_read', 'scene_edit', 'work_show'].entries()) {
    watch.run(String(i), command, {});
    watch.end(String(i), i === 2 ? 'missing file' : undefined);
  }
  const done = watch.view().acts.filter((a) => a.end !== null);
  const rows = compactActivity(done);
  expect(rows[0]?.times).toBe(2);
  expect(rows[1]?.problem).toBe('missing file');
  expect(rows.slice(-2)).toEqual(done.slice(-2));
  expect(done).toHaveLength(5);
});
