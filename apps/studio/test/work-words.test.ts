import { describe, expect, it } from 'vitest';
import type { EditStep } from '@genesis/agent/work';
import { clockOf, fateOf, keptFiles, linesOf, madeOf, spent, statusOf, tint } from '../src/ui/work-words.ts';

const now = 10_000_000, round = { at: now - 1000, words: 'x', task: 1, scene: 's', window: 'w' }, base = { round: null, paused: null, status: 'idle' as const, seen: null, listening: 0, tasks: [] };
describe('what the Agent view says', () => {
  it('about the agent', () => {
    const say = (x: object, name: string | null = null): string => statusOf({ ...base, ...x }, name, now).text, task = { n: 1, at: 1, text: 't', about: null };
    expect(statusOf(null).text).toBe('No connection to the host');
    expect(say({})).toBe('No agent is connected');
    expect(say({ listening: 1 }, 'Codex')).toBe('Codex waits for a task');
    expect(say({ tasks: [task] })).toBe('Your task waits for an agent');
    expect(say({ round, status: 'working', seen: now })).toBe('The agent works');
    expect(say({ round, status: 'review' }, 'Claude')).toBe('Claude asks you to look');
    expect(say({ round: { ...round, at: 0 }, status: 'working', seen: now - 600_000 }, 'Claude')).toBe('No sign of Claude for 10 minutes');
    expect(say({ round, paused: now })).toMatch(/^Paused by you at/);
  });
  it('about a step', () => {
    const step: EditStep = { n: 1, at: 1, why: 'w', agent: 'a', kind: 'edit', state: 'done', changes: [{ place: 'gear', was: null, now: { generator: 'g@1' } }, { place: 'gear.teeth', was: null, now: { value: 3 } }, { place: '~grade.bloom', was: 0.1, now: 0.2 }] };
    const lines = linesOf(step, () => undefined);
    expect(lines).toHaveLength(2); expect(lines[1]).toContain('0.1 to 0.2');
    expect(fateOf(step)).toBe(''); expect(fateOf({ state: 'undone' })).toBe('You took this back.');
  });
});

it('says when an agent of the studio is gone', () => {
  const v = { round: { at: 0, words: null, task: null, scene: 'a', window: 'w' }, paused: null, status: 'working' as const, seen: 1000, listening: 0, tasks: [] };
  expect(statusOf(v, 'Claude', 2000, true)).toMatchObject({ text: 'Claude has ended its work', tone: 'wait' });
  expect(statusOf({ ...v, round: null, status: 'idle' }, 'Claude', 2000, true).tone).toBe('off');
  expect(statusOf({ ...v, round: null, status: 'idle' }, 'Claude', 2000).tone).toBe('on');
});

it('names what code makes, not its file', () => {
  const g = (title: string, fresh: boolean) => ({ id: 'made.x', title, new: fresh });
  expect([madeOf({ path: 'a/glass.ts', before: null, generators: [g('Glass jellyfish', true)] }), madeOf({ path: 'a/glass.ts', before: 'x', generators: [g('Glass jellyfish', false)] }), madeOf({ path: 'a/noise.ts', before: 'x' })])
    .toEqual(['New generator: Glass jellyfish', 'New code for Glass jellyfish', 'Changed file: noise.ts']);
});

it('counts time and marks code', () => {
  expect([clockOf(7000), clockOf(750_000), spent(400), spent(34_200), spent(75_000)]).toEqual(['0:07', '12:30', '1 s', '34 s', '1:15 min']);
  const code = "const a = 'x // y'; // end\nlet b = 'open", parts = tint(code);
  expect(parts.map((p) => p[1]).join('')).toBe(code);
  expect(parts.filter((p) => p[0])).toEqual([['keyword', 'const'], ['string', "'x // y'"], ['comment', '// end'], ['keyword', 'let'], ['string', "'open"]]);
});
it('names the other scene after Undo and still explains older rounds and retained mixes', () => {
  const file = 'packages/library/src/made/bell.ts';
  expect(keptFiles({ left: [file], whyLeft: { [file]: 'the saved scene “Hall” needs bell.ts' } })).toBe('Kept bell.ts. The saved scene “Hall” needs bell.ts.');
  expect(keptFiles({ left: [file, 'out/sound/versions/soft.mp4'] })).toBe('Undo could not safely change bell.ts. The mix stays. Undo could not safely remove soft.mp4.');
});
