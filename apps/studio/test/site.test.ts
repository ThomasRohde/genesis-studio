import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLibrary } from '@genesis/library';
import { packFiles, unpackFiles } from '@genesis/agent/model-files';
import { applyEdit } from '@genesis/runtime';
import { findScene, isSaved, listScenes } from '../src/scenes.ts';
import { blankScene } from '../src/ui/blank.ts';
import { firstFrame, prepareRecorder } from '../src/web/site/export.ts';
import { asFile, checkScene, copies, copyStorage, fromFile, LIMIT, readCopy, saveCopy } from '../src/web/site/projects.ts';
import { Previews } from '../src/web/site/previews.ts';
import { parseEdits } from '../src/web/site/tools.ts';
import { contextOf, initialAccess, register, rememberAccess, tool, type Context, type Tool } from '../src/web/site/webmcp.ts';

const registry = createLibrary(), blank = blankScene();
function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
    getItem: (k) => values.get(k) ?? null, setItem(k, v) { values.set(k, v); },
    removeItem(k) { values.delete(k); }, clear() { values.clear(); },
  };
}

describe('WebM previews', () => {
  afterEach(() => vi.unstubAllGlobals());
  function player() {
    const video = {
      videoWidth: 0, videoHeight: 0, load: vi.fn(), removeAttribute: vi.fn(),
      onloadeddata: null as (() => void) | null, onerror: null as (() => void) | null,
    };
    vi.stubGlobal('document', { createElement: () => video });
    return video;
  }
  it('refuses a header-only recording and an audio-only file even when there are bytes', async () => {
    const video = player(), header = new Blob([new Uint8Array(110)], { type: 'video/webm' });
    for (const event of ['onerror', 'onloadeddata'] as const) {
      const check = firstFrame(header, new AbortController().signal);
      video[event]!();
      await expect(check).rejects.toThrow('could not capture a picture');
    }
    expect(video.removeAttribute).toHaveBeenCalledWith('src');
  });
  it('accepts a decoded picture and cancels a pending check on Stop', async () => {
    const video = player(), data = new Blob(['preview']), job = new AbortController();
    const check = firstFrame(data, job.signal);
    video.videoWidth = 640; video.videoHeight = 360;
    video.onloadeddata!();
    await expect(check).resolves.toBeUndefined();
    const next = firstFrame(data, job.signal);
    job.abort();
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    expect(video.onloadeddata).toBeNull();
  });
  it('discards the cold start before recording, and stops the encoder if cancelled', async () => {
    const job = new AbortController();
    const encoder = { state: 'inactive', start() { this.state = 'recording'; }, stop() { this.state = 'inactive'; } };
    const rec = encoder as unknown as MediaRecorder;
    const ready = prepareRecorder(rec, job.signal);
    expect(rec.state).toBe('recording');
    rec.onstart!(new Event('start'));
    expect(rec.state).toBe('inactive');
    rec.onstop!(new Event('stop'));
    await ready;
    expect(rec.onstart).toBeNull();
    const next = prepareRecorder(rec, job.signal);
    job.abort();
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    expect(rec.state).toBe('inactive');
    expect(rec.onstop).toBeNull();
  });
});

describe('Web projects', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('can offer a file instead when the browser denies access to storage', () => {
    const localStorage = storage();
    vi.stubGlobal('window', { localStorage });
    expect(copyStorage()).toBe(localStorage);
    vi.stubGlobal('window', { get localStorage() { throw new DOMException('Denied', 'SecurityError'); } });
    expect(copyStorage()).toBeUndefined();
  });
  it('drops pending pictures when Scenes closes and reuses finished pictures when reopened', async () => {
    const queue = new Previews<number>(), first = Promise.withResolvers<number>(), draw = vi.fn(async () => 2);
    let open = true;
    const a = queue.request('first', () => open, () => first.promise);
    const b = queue.request('next', () => open, draw);
    await Promise.resolve();
    expect(draw).not.toHaveBeenCalled();
    open = false;
    first.resolve(1);
    await expect(a).resolves.toBe(1);
    await expect(b).rejects.toMatchObject({ name: 'AbortError' });
    expect(draw).not.toHaveBeenCalled();
    open = true;
    await expect(queue.request('first', () => open, draw)).resolves.toBe(1);
    await expect(queue.request('next', () => open, draw)).resolves.toBe(2);
    expect(draw).toHaveBeenCalledTimes(1);
  });
  it('does not cache a failed picture or stop other previews', async () => {
    const queue = new Previews<number>();
    await expect(queue.request('scene', () => true, async () => { throw Error('Try again'); })).rejects.toThrow('Try again');
    await expect(queue.request('scene', () => true, async () => 1)).resolves.toBe(1);
  });
  it('round-trips the public examples and a new scene in the desktop file format', () => {
    const builtIn = listScenes().filter(({ name }) => !isSaved(name));
    expect(builtIn.length).toBeGreaterThanOrEqual(14);
    for (const doc of [blank, ...builtIn.map(({ name }) => findScene(name))]) {
      const file = asFile(doc);
      expect(unpackFiles(file)?.map((f) => f.name)).toEqual(['genesis-project-1.json']);
      expect(fromFile(file, registry), doc.name).toEqual(JSON.parse(JSON.stringify(doc)));
    }
  });
  it('makes separate named copies and ignores other site data and a broken entry', () => {
    const store = storage();
    store.setItem('another.app', 'unrelated');
    store.setItem('genesis.pages.copy.broken', '{');
    saveCopy(store, ' A ', blank);
    saveCopy(store, 'B', { ...blank, title: 'Version B' });
    const saved = copies(store);
    expect(saved.map((r) => r.label).sort()).toEqual(['A', 'B']);
    expect(readCopy(store, saved.find((r) => r.label === 'B')!.key, registry).title).toBe('Version B');
    expect(() => readCopy(store, 'another.app', registry)).toThrow();
    expect(() => saveCopy(store, ' ', blank)).toThrow();
  });
  it('rejects broken, oversized and multi-part transfers before opening them', () => {
    const doc = asFile(blank), parts = unpackFiles(doc)!, bytes = new Uint8Array();
    expect(() => fromFile(doc.subarray(0, -1), registry)).toThrow();
    expect(() => fromFile(new Uint8Array(LIMIT + 1), registry)).toThrow(/2 MB/);
    for (const name of ['code/extra.ts', 'models/part.model', 'audio/track.wav', 'genesis-production-1.json']) {
      expect(() => fromFile(packFiles([...parts, { name, bytes }]), registry)).toThrow(/desktop/);
    }
    expect(() => fromFile(packFiles([{ name: 'other.json', bytes: parts[0].bytes }]), registry)).toThrow(/desktop/);
  });
  it('refuses invalid timing, graphs, missing generators, model references and malformed tracks', () => {
    for (const changes of [{ fps: 0 }, { shots: [] }, { duration: -1 }, { grade: {} }, { tracks: [false] },
      { nodes: [...blank.nodes, blank.nodes[0]] }, ...['model.imported@1', 'missing.example@1'].map((generator) => ({
        nodes: [...blank.nodes, { id: 'outside', generator }],
      }))]) {
      expect(() => checkScene({ ...blank, ...changes }, registry)).toThrow();
    }
  });
  it('uses the desktop edit vocabulary and disallows changing the scene identifier', () => {
    const edit = { op: 'set-param', node: 'camera', param: 'focalLength', value: 68 };
    const next = parseEdits([edit]).reduce(applyEdit, blank);
    expect(checkScene(next, registry).nodes.find((n) => n.id === 'camera')?.params?.focalLength).toBe(68);
    expect(() => parseEdits([edit, { op: 'source.write' }])).toThrow();
    expect(() => parseEdits([{ op: 'set-scene', value: { name: 'other' } }])).toThrow();
    expect(() => parseEdits(Array(65).fill(edit))).toThrow();
    expect(() => parseEdits([])).toThrow();
  });
});

describe('WebMCP', () => {
  afterEach(() => vi.unstubAllGlobals());
  const read = tool('get', 'Read', true, {}, [], () => 'ok');
  const write = tool('set', 'Change', false, { value: { type: 'number' } }, ['value'], ({ value }) => value);
  it('prefers the document API, supports a navigator host, and works without either', () => {
    const first = { registerTool() {} }, second = { registerTool() {} };
    const doc = { modelContext: first } as unknown as Document, nav = { modelContext: second } as unknown as Navigator;
    expect(contextOf(doc, nav)).toBe(first);
    expect(contextOf({} as Document, nav)).toBe(second);
    expect(contextOf({} as Document, {} as Navigator)).toBeUndefined();
  });
  it('publishes the chosen tools, cancels captured references and rejects invalid input', async () => {
    const live = new Map<string, Tool>(), changed = vi.fn();
    const host: Context = { registerTool(t, { signal }) {
      live.set(t.name, t); signal.addEventListener('abort', () => live.delete(t.name));
    } };
    const stop = register(host, [read, write], 'edit', changed), captured = live.get('set')!;
    await expect(captured.execute({ value: 5 })).resolves.toBe(5);
    expect(changed).toHaveBeenCalledWith('set');
    for (const bad of [{}, { value: Infinity }, { value: '5' }, { value: 3, file: 'file' }]) await expect(captured.execute(bad)).rejects.toThrow();
    stop();
    const end = register(host, [read, write], 'read', changed);
    expect([...live.keys()]).toEqual(['get']);
    await expect(captured.execute({ value: 6 })).rejects.toThrow(/no longer/);
    expect(changed).toHaveBeenCalledTimes(1);
    end(); register(host, [read, write], 'off', changed);
    expect(live.size).toBe(0);
  });
  it('cleans up a partially registered host and observes client cancellation', async () => {
    const calls: Tool[] = [], unregisterTool = vi.fn();
    const api: Context = { registerTool(t) { if (calls.length) throw Error('unavailable'); calls.push(t); }, unregisterTool };
    expect(() => register(api, [read, write], 'edit', vi.fn())).toThrow('unavailable');
    expect(unregisterTool).toHaveBeenCalledWith('get');
    await expect(calls[0].execute({})).rejects.toThrow(/no longer/);
    calls.length = 0;
    register(api, [read], 'read', vi.fn());
    await expect(calls[0].execute({}, { signal: AbortSignal.abort() })).rejects.toThrow(/no longer/);
  });
  it('remembers restrictions across loads and defaults to off when storage is blocked', () => {
    vi.stubGlobal('localStorage', storage());
    expect(initialAccess()).toBe('edit');
    for (const mode of ['read', 'off'] as const) { rememberAccess(mode); expect(initialAccess()).toBe(mode); }
    vi.stubGlobal('localStorage', undefined);
    expect(initialAccess()).toBe('off');
    expect(() => rememberAccess('read')).not.toThrow();
  });
});
