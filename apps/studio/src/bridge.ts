import { GenesisError, toDiagnostics, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { applyEdit, checkLoop, validateDocument, type Engine } from '@genesis/runtime';
import { inspectCamera } from '@genesis/library';
import type { CommandInput, PageRender, PageRenderResult, RpcResult } from '@genesis/agent';
import { findScene, listScenes } from './scenes.ts';

/** Executes protocol commands against an engine. The headless page and the studio use the same code. */
export function createExecutor(engine: Engine, token: string): (method: string, params: never) => Promise<unknown> {
  const pick = (scene?: string, edits?: readonly unknown[], given?: SceneDocument): SceneDocument => {
    const doc = ((edits ?? []) as SceneEdit[]).reduce(applyEdit, given ?? (scene ? findScene(scene) : engine.document));
    const errors = validateDocument(doc, engine.registry).filter((d) => d.severity === 'error');
    if (errors.length) throw new GenesisError(errors);
    return doc;
  };
  const table: Record<string, (i: never) => unknown> = {
    'scene.list': () => listScenes(),
    'scene.open': ({ scene }: CommandInput<'scene.open'>) => { engine.open(findScene(scene)); return { opened: scene }; },
    'scene.create': ({ document }: CommandInput<'scene.create'>) => { engine.open(document as unknown as SceneDocument); return { opened: engine.document.name }; },
    'scene.get': () => engine.document,
    'scene.edit': ({ edits, label }: CommandInput<'scene.edit'>) => { 
      engine.edit(edits as SceneEdit[], 'agent', label);
      const h = engine.timeline, tracks = engine.document.tracks ?? [];
      // Without this note the edit seems to do nothing, because the keys win.
      const hidden = (edits as SceneEdit[]).flatMap((x) => (x.op === 'set-param' && tracks.some((t) => t.node === x.node && t.param === x.param) ? [`${x.node}.${x.param}`] : []));
      return { applied: edits.length, step: h.cursor, label: h.entries[h.cursor].label, ...(hidden.length ? { note: `${hidden.join(', ')} has keys, and they win over the value you set. Use set-track or remove-track.` } : {}) };
    },
    'scene.undo': () => ({ undone: engine.undo() }),
    'scene.redo': () => ({ redone: engine.redo() }),
    'scene.history': () => { const h = engine.timeline; return { cursor: h.cursor, steps: h.entries.map((e, i) => ({ step: i, label: e.label, author: e.author, at: new Date(e.at).toISOString() })) }; },
    'scene.validate': async ({ scene }: CommandInput<'scene.validate'>) => engine.exclusive(async () => {
      const cooked = await engine.cook(0, pick(scene));
      await engine.check(cooked); // compiles every shader of the scene
      const diagnostics = [...cooked.diagnostics, ...checkLoop(cooked), ...engine.gpu.errors];
      return { ok: !diagnostics.some((d) => d.severity === 'error'), diagnostics };
    }),
    'scene.inspect': async ({ scene }: CommandInput<'scene.inspect'>) => engine.exclusive(async () => {
      const cooked = await engine.cook(0, pick(scene));
      await engine.check(cooked);
      return {
        nodes: cooked.nodes, lights: cooked.scene.lights.map((l) => l.name), ...engine.stats(),
        instances: cooked.scene.instances.map((s) => ({ name: s.name, count: s.count, trianglesEach: s.shape.kind === 'mesh' ? s.shape.indices.length / 3 : s.shape.kind === 'sphere' ? 'exact sphere' : s.shape.kind, material: s.material.name, moves: s.dynamic })),
      };
    }),
    'camera.inspect': async ({ scene, shot, edits }: CommandInput<'camera.inspect'>) => engine.exclusive(async () => {
      const cooked = await engine.cook(0, pick(scene, edits)), d = cooked.document, shots = d.shots.filter((s) => !shot || s.id === shot);
      if (!shots.length) throw new GenesisError({ severity: 'error', code: 'shot.unknown', message: `there is no shot "${shot}"`, hint: `shots: ${d.shots.map((s) => s.id).join(', ')}` });
      return Object.fromEntries(shots.map((s) => [s.id, inspectCamera((t) => cooked.pose(s, t), s.start, s.end, d.fps, d.metresPerUnit, d.loop && d.shots.length === 1)]));
    }),
    'generators.list': ({ category }: CommandInput<'generators.list'>) => engine.registry.list().filter((g) => !category || g.category === category).map((g) => ({ id: g.id, version: g.version, category: g.category, title: g.title, summary: g.summary, temporal: g.temporal })),
    'generators.describe': ({ id }: CommandInput<'generators.describe'>) => engine.registry.describe(engine.registry.resolve(id)),
    'page.document': ({ scene, edits }: { scene?: string; edits?: unknown[] }) => pick(scene, edits),
    'page.render': async (i: PageRender): Promise<PageRenderResult> => {
      const from = pick(i.scene, i.edits, i.document as SceneDocument | undefined);
      const doc = i.variation ? engine.variation(i.variation.seed, i.variation.amount, i.variation.nodes, from) : from;
      const f = await engine.render({ time: i.time, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, maxBounces: i.bounces, mode: i.mode, depth: i.depth ?? 8, transparent: i.transparent ?? false, ...(i.shot ? { shot: i.shot } : {}) }, doc);
      const sent = await fetch(`/genesis/upload/${i.upload}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new Blob([f.pixels]) });
      if (!sent.ok) throw new Error(`upload failed with ${sent.status}`);
      return { ms: f.ms, samples: f.samples, ...(i.variation ? { variedParams: Object.fromEntries(doc.nodes.map((n) => [n.id, { ...n.params }])) } : {}) };
    },
  };
  return async (method, params) => {
    const f = table[method];
    if (!f) throw new GenesisError({ severity: 'error', code: 'command.unknown', message: `the page cannot run "${method}"` });
    return f(params);
  };
}

/** Exact versions of what can change a pixel without a change in the source. Chrome names the driver only with its developer features on. */
async function versions(engine: Engine): Promise<{ browser: string; driver: string }> {
  type Brands = { fullVersionList?: { brand: string; version: string }[] };
  const data = (navigator as { userAgentData?: { getHighEntropyValues(hints: string[]): Promise<Brands> } }).userAgentData;
  const list = (await data?.getHighEntropyValues(['fullVersionList']).catch(() => undefined))?.fullVersionList ?? [];
  const info = engine.gpu.adapter.info as GPUAdapterInfo & { driver?: string };
  return { browser: list.filter((b) => !/not.?a.?brand/i.test(b.brand)).map((b) => `${b.brand} ${b.version}`).sort().join(', '), driver: info.driver || info.description };
}

/** Connects a page to the host. Returns a function that closes the connection. The host may also tell a studio window about events, and null means that the connection ended. */
export function connectBridge(engine: Engine, token: string, role: 'render' | 'studio' = 'render', onEvent: (event: string | null, data?: unknown) => void = () => undefined): () => void {
  const execute = createExecutor(engine, token);
  const ws = new WebSocket(`ws://${location.host}/genesis/bridge?role=${role}&token=${token}`);
  ws.onopen = async () => ws.send(JSON.stringify({ ready: { ...engine.gpu.info, ...(await versions(engine)) } }));
  ws.onmessage = async (e) => {
    const { event, data, id, method, params } = JSON.parse(String(e.data)) as { event?: string; data?: unknown; id: string; method: string; params: never };
    if (event !== undefined) { onEvent(event, data); return; }
    let reply: RpcResult;
    try { reply = { ok: true, result: await execute(method, params) }; } catch (error) { reply = { ok: false, diagnostics: toDiagnostics(error) }; }
    ws.send(JSON.stringify({ id, reply }));
  };
  ws.onclose = () => onEvent(null);
  return () => ws.close();
}
