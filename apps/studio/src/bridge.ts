import { recoveryChanged } from './ui/continuity.ts';
import { GenesisError, toDiagnostics, type Diagnostic, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { applyEdit, checkLoop, validateDocument, type Engine, type History, withoutEffect } from '@genesis/runtime';
import { inspectCamera, inspectSight, objectsOf } from '@genesis/library';
import type { CommandInput, Measured, PageRender, PageRenderResult, RpcResult, WindowNews, WindowReport } from '@genesis/agent';
import type { Start } from '@genesis/agent/work';
import { plainEdits } from '@genesis/agent/work-changes';
import { knownPart } from './known.ts';
import { measure, type HowToMeasure } from './measure.ts';
import { findScene, listScenes } from './scenes.ts';
import { Slower } from './slower.ts';
import { runTrial, type Problem, type TrialBundle } from './ui/sandbox.ts';
import { checkKernel } from './ui/shader.ts';

/** What the host adds to a call. */
export interface CallNotes {
  /** Name of the agent. It signs its steps, and in the render page it has an open scene of its own. */
  readonly by?: string;
  /** The scene that the agent worked on last. If another one is open by now, a change is refused, because it was meant for that one. */
  readonly saw?: string;
  /** The open scene of this agent, for a render page that started again. */
  readonly restore?: { readonly document: SceneDocument; readonly unsaved: boolean };
}
/** The side of a studio window that agents meet. */
export interface StudioView {
  /** The document as it was opened or last saved. Null when nothing on disk stands behind it. */
  readonly clean: SceneDocument | null;
  readonly unsaved: boolean;
  /** Why the last call did not work. */
  readonly problems: readonly Diagnostic[];
  hear(event: string | null, data?: unknown): void;
  /** Called whenever something about the window changes. */
  subscribe(f: () => void): () => void;
  open(scene: string): Promise<boolean>;
  /** Shows a document that is somebody's new work. */
  take(document: SceneDocument, author: string): void;
  /** The project on disk behind the open scene. */
  readonly project?: { readonly name: string; readonly hash: string } | null;
  /** Puts a scene back as it stood earlier. */
  restore?(start: Start): void;
  /** An agent saved `document` under this name. */
  saved(document: SceneDocument, name: string, hash: string): void;
  /** What an agent may know about the window. */
  report?(): WindowReport;
  snapshot?(): Promise<{ readonly width: number; readonly height: number; readonly pixels: Uint8Array<ArrayBuffer> } | null>;
  /** An agent took the picture, and no list of steps shows it. */
  looked?(): void;
  bring?(view: string): { readonly view: string; readonly shown: boolean; readonly note?: string };
  /** An agent works here from now on. */
  meet?(agent: string): void;
  news?(agent: string): Promise<WindowNews>;
}
let libraries = 0;
let inspect = inspectCamera, look = inspectSight;
// Without this line, a change of the library reloads the whole studio window, and the person loses the undo history.
if (import.meta.hot) import.meta.hot.accept('@genesis/library', (next) => { if (next) ({ inspectCamera: inspect, inspectSight: look } = next as unknown as typeof import('@genesis/library')); });
/** The library in this page was replaced. */
export const libraryChanged = (): void => { libraries++; };
const libraryStamp = (): number => performance.timeOrigin + libraries;
interface Desk { history: History | null; clean: SceneDocument | null; told: SceneDocument | null }
/** What a command leaves behind: its result, the name of the open scene, and in the render page the open scene itself when it changed, because a reload would lose it. */
export interface Outcome { readonly result: unknown; readonly scene?: string; readonly desk?: { readonly document: SceneDocument; readonly unsaved: boolean } }

/** How often a render says how far it is. */
const DRAWN_MS = 500;
/**
 * Executes protocol commands against an engine. The headless page and the studio use the same code.
 * A studio window has one open scene, which the person and the agents in it share. The render page has one for each agent.
 */
export function createExecutor(engine: Engine, token: string, view?: StudioView, drawn: (upload: string, part: number) => void = () => undefined): (method: string, params: never, notes?: CallNotes) => Promise<Outcome> {
  const desks = new Map<string, Desk>();
  /** Set for the first, synchronous part of a command. */
  let me = 'agent', clean: SceneDocument | null = null, saving: SceneDocument | null = null;
  const cleanNow = (): SceneDocument | null => (view ? view.clean : clean);
  /** Steps since the scene was opened or saved. */
  const open = (): { author: string }[] => { if (view && !view.unsaved) return []; const { entries, cursor } = engine.timeline, steps = entries.slice(0, cursor + 1); return steps.slice(steps.findLastIndex((e) => e.document === cleanNow()) + 1); };
  /** Makes room for another scene. Unsaved work goes to the host, which keeps a copy. `others` says that not all of it is from the agent. */
  const leave = (): { replaced?: SceneDocument; others?: boolean } => {
    const steps = open();
    if (steps.length === 0) return {};
    const others = steps.some((s) => s.author !== me);
    return { replaced: engine.document, ...(others ? { others } : {}) };
  };
  const mine = (e: { author: string } | undefined, what: string): void => {
    if (e && e.author !== me) throw new GenesisError({ severity: 'error', code: 'step.not-yours', message: `the ${what} step was made by ${e.author === 'you' ? 'the person' : 'somebody else'}, so you cannot take it over`, hint: 'scene.history shows who did what. Change values with scene.edit instead' });
  };
  const slower = new Slower();
  const pick = (scene?: string, edits?: readonly unknown[], given?: SceneDocument): SceneDocument => {
    const from = given ?? (scene ? findScene(scene) : engine.document), doc = plainEdits((edits ?? []) as SceneEdit[]).reduce(applyEdit, from);
    // A value under an animation would change nothing. In a trial nobody would know why, so it is refused there too.
    const silent = withoutEffect(from, doc, (edits ?? []) as SceneEdit[]);
    if (silent.length) throw new GenesisError(silent);
    const errors = validateDocument(doc, engine.registry).filter((d) => d.severity === 'error');
    if (errors.length) throw new GenesisError(errors);
    return doc;
  };
  const deliver = async (upload: string, pixels: Uint8Array<ArrayBuffer>): Promise<void> => {
    const sent = await fetch(`/genesis/upload/${upload}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new Blob([pixels]) });
    if (!sent.ok) throw new Error(`upload failed with ${sent.status}`);
  };
  const table: Record<string, (i: never) => unknown> = {
    'scene.list': () => listScenes(),
    'scene.open': ({ scene, document }: CommandInput<'scene.open'> & { document?: SceneDocument }) => {
      const left = leave();
      if (view) return view.open(scene).then((ok) => { if (!ok) throw new GenesisError([...view.problems]); return { opened: scene, ...left }; });
      engine.open(document ?? findScene(scene)); clean = engine.document;
      return { opened: scene, ...left };
    },
    'scene.create': ({ document }: CommandInput<'scene.create'>) => {
      const left = leave(), doc = document as unknown as SceneDocument;
      if (view) view.take(doc, me); else { engine.open(doc, me); clean = null; }
      return { opened: engine.document.name, ...left };
    },
    'scene.get': () => engine.document,
    'scene.edit': ({ edits, label }: CommandInput<'scene.edit'>) => {
      pick(undefined, edits);
      engine.edit(edits as SceneEdit[], me, label);
      const h = engine.timeline;
      return { applied: edits.length, step: h.cursor, label: h.entries[h.cursor].label };
    },
    'scene.undo': () => { const h = engine.timeline; if (h.cursor > 0) mine(h.entries[h.cursor], 'last'); return { undone: engine.undo() }; },
    'scene.redo': () => { const h = engine.timeline; mine(h.entries[h.cursor + 1], 'next'); return { redone: engine.redo() }; },
    'scene.history': () => { const h = engine.timeline; return { cursor: h.cursor, steps: h.entries.map((e, i) => ({ step: i, label: e.label, author: e.author, at: new Date(e.at).toISOString() })) }; },
    'scene.validate': async ({ scene, document }: CommandInput<'scene.validate'> & { document?: SceneDocument }) => { const doc = pick(scene, undefined, document); return engine.exclusive(async () => {
      const cooked = await engine.cook(0, doc);
      await engine.check(cooked); // compiles every shader of the scene
      const diagnostics = [...cooked.diagnostics, ...checkLoop(cooked), ...engine.maps.notes(cooked.scene), ...engine.gpu.errors];
      return { ok: !diagnostics.some((d) => d.severity === 'error'), diagnostics };
    }); },
    'scene.inspect': async ({ scene, document }: CommandInput<'scene.inspect'> & { document?: SceneDocument }) => { const doc = pick(scene, undefined, document); return engine.exclusive(async () => {
      const cooked = await engine.cook(0, doc);
      await engine.check(cooked);
      return {
        nodes: cooked.nodes, lights: cooked.scene.lights.map((l) => l.name), ...engine.stats(),
        instances: cooked.scene.instances.map((s) => ({ name: s.name, count: s.count, trianglesEach: s.shape.kind === 'mesh' ? s.shape.indices.length / 3 : s.shape.kind === 'sphere' ? 'exact sphere' : s.shape.kind, material: s.material.name, moves: s.dynamic })),
      };
    }); },
    'camera.inspect': async ({ scene, shot, edits, document }: CommandInput<'camera.inspect'> & { document?: SceneDocument }) => { const doc = pick(scene, edits, document); return engine.exclusive(async () => {
      const cooked = await engine.cook(0, doc), d = cooked.document, shots = d.shots.filter((s) => !shot || s.id === shot);
      if (!shots.length) throw new GenesisError({ severity: 'error', code: 'shot.unknown', message: `there is no shot "${shot}"`, hint: `shots: ${d.shots.map((s) => s.id).join(', ')}` });
      const sight = look(objectsOf(d, cooked.outputOf, (g) => engine.registry.resolve(g)), d.shots.map((s) => ({ id: s.id, start: s.start, end: s.end, pose: (t) => cooked.pose(s, t) })), d.fps, d.aspect ? d.aspect[0] / d.aspect[1] : 16 / 9, shots.map((s) => s.id));
      return Object.fromEntries(shots.map((s) => {
        const r = inspect((t) => cooked.pose(s, t), s.start, s.end, d.fps, d.metresPerUnit, d.loop && d.shots.length === 1), { shows, outside } = sight[s.id];
        // What another shot shows, or what only comes and goes, may be meant. What nobody ever sees is worth a word.
        return [s.id, { ...r, shows, outside, notes: [...outside.filter((o) => o.seenIn.length === 0 && !o.part).map((o) => o.says), ...r.notes] }];
      }));
    }); },
    'generators.list': ({ category }: CommandInput<'generators.list'>) => engine.registry.list().filter((g) => !category || g.category === category).map((g) => ({ id: g.id, version: g.version, category: g.category, title: g.title, summary: g.summary, temporal: g.temporal })),
    'generators.describe': ({ id }: CommandInput<'generators.describe'>) => engine.registry.describe(engine.registry.resolve(id)),
    /** The host writes the file between these two. Edits made meanwhile are not in it and stay unsaved. */
    'page.saving': () => (saving = engine.document),
    'page.saved': ({ name, hash }: { name: string; hash: string }) => { if (saving) { if (view) view.saved(saving, name, hash); else clean = saving; } return {}; },
    'page.document': async ({ scene, edits, document, cook }: { scene?: string; edits?: unknown[]; document?: SceneDocument; cook?: boolean }) => {
      const proposed = pick(scene, edits, document);
      if (cook) await engine.exclusive(async () => {
        const trial = engine.newCooker();
        try {
          const { diagnostics } = await trial.cook(proposed);
          const errors = diagnostics.filter((d) => d.severity === 'error');
          if (errors.length) throw new GenesisError(errors);
        } finally { trial.dispose(); }
      });
      return proposed;
    },
    /** These three serve the desk of the agent's work in a studio window. */
    'page.standing': (): Start => ({ document: engine.document, project: view?.project ?? null, clean: view?.unsaved ? view.clean : null, unsaved: view?.unsaved ?? false }),
    'page.edit': ({ edits, label, author }: { edits: SceneEdit[]; label: string; author: string }) => { engine.edit(plainEdits(edits), author, label); return {}; },
    'page.restore': (start: Start) => { view?.restore?.(start); return {}; },
    /** Tries a draft of the code in the sandbox and compiles its shaders. Nothing of it runs in this page. */
    'page.trial': async ({ bundle, document: doc, text }: { bundle: TrialBundle; document: SceneDocument; text: string }) => {
      const t = await runTrial(bundle, doc), problems: Problem[] = [...t.problems], all = [...t.programs];
      if (!problems.some((p) => p.severity === 'error')) for (const k of t.kernels) for (const p of await checkKernel(engine.gpu.device, k.code, new Map(all.filter(([id]) => k.programs.includes(id))), text)) if (!problems.some((q) => q.message === p.message && q.line === p.line)) problems.push(p);
      return { problems, alone: t.alone, skipped: t.skipped };
    },
    /** What this studio can make of a scene from somebody else. */
    'page.known': ({ document: doc, except }: { document: SceneDocument; except: readonly string[] }) => knownPart(doc, engine.registry, except),
    /** Another number after each change of the library, also after a reload. */
    'page.library': () => libraryStamp(),
    'page.look': async ({ upload, tell }: { upload?: string; tell?: boolean }) => {
      const now = view?.report?.(), p = upload ? await view?.snapshot?.() : null;
      if (!p) return now;
      await deliver(upload!, p.pixels);
      if (tell) view?.looked?.();
      return { ...now, drawn: { width: p.width, height: p.height } };
    },
    'page.show': ({ view: name }: { view: string }) => view?.bring?.(name),
    'page.news': (): Promise<WindowNews> => view?.news?.(me) ?? Promise.resolve({ said: [], problems: [] }),
    'page.measure': ({ document: doc, scene, edits, ...how }: HowToMeasure & { document?: SceneDocument; scene?: string; edits?: unknown[] }): Promise<Measured> => measure(engine, pick(scene, undefined, doc), edits ? pick(scene, edits, doc) : null, how),
    'page.render': async (i: PageRender): Promise<PageRenderResult> => {
      const from = pick(i.scene, i.edits, i.document as SceneDocument | undefined);
      const doc = i.variation ? engine.variation(i.variation.seed, i.variation.amount, i.variation.nodes, from) : from;
      let told = performance.now();
      const f = await engine.render({ time: i.time, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, maxBounces: i.bounces, mode: i.mode, depth: i.depth ?? 8, transparent: i.transparent ?? false, ...(i.shot ? { shot: i.shot } : {}), ...(i.close ? { close: i.close } : {}), ...(i.within ? { within: i.within * 1000, keepSize: i.keepSize ?? false } : {}), onProgress: (n, of) => { if (performance.now() - told >= DRAWN_MS) { told = performance.now(); drawn(i.upload, n / of); } } }, doc);
      await deliver(i.upload, f.pixels);
      // A close look at one thing is slower or faster by itself, so it says nothing about the scene.
      const slow = f.drawing && !i.close && !i.variation && !i.edits?.length ? slower.see({ doc, codeOf: (g) => engine.registry.resolve(g), ...f.drawing }) : null, note = [f.note, slow].filter(Boolean).join('. ');
      return { ms: f.ms, width: f.width, height: f.height, samples: f.samples, ...(f.spent ? { spent: f.spent } : {}), ...(note ? { note } : {}), ...(i.variation ? { variedParams: Object.fromEntries(doc.nodes.map((n) => [n.id, { ...n.params }])) } : {}) };
    },
  };
  const run = (method: string, params: never, saw?: string): unknown => {
    const f = table[method];
    if (!f) throw new GenesisError({ severity: 'error', code: 'command.unknown', message: `the page cannot run "${method}"` });
    if (saw !== undefined && engine.timeline.entries.length && engine.document.name !== saw) throw new GenesisError({ severity: 'error', code: 'scene.changed', message: `"${engine.document.name}" is open now, and you worked on "${saw}", so nothing was changed`, hint: 'look at the open scene with scene.get, or work on a scene of your own with scene.use --window beside' });
    return f(params);
  };
  return async (method, params, { by, saw, restore } = {}) => {
    me = by ?? 'agent';
    const named = (): { scene?: string } => (engine.timeline.entries.length ? { scene: engine.document.name } : {});
    if (view && by !== undefined) view.meet?.(by);
    if (view || by === undefined) { const result = await run(method, params, saw); return { result, ...named() }; }
    let desk = desks.get(by);
    if (!desk) { desks.set(by, (desk = { history: null, clean: null, told: null })); }
    const others = engine.hold(desk.history);
    clean = desk.clean;
    let result: unknown, left: Omit<Outcome, 'result'> = {};
    // No command reads the open scene after its first wait, so the scenes can be exchanged as soon as it returns.
    try {
      if (restore && !desk.history) { engine.open(restore.document, restore.unsaved ? by : undefined); clean = restore.unsaved ? null : engine.document; }
      result = run(method, params, saw);
      if (engine.timeline.entries.length) { left = { ...named(), ...(desk.told === engine.document && method !== 'page.saved' ? {} : { desk: { document: engine.document, unsaved: open().length > 0 } }) }; desk.told = engine.document; }
    } finally { desk.clean = clean; desk.history = engine.hold(others); }
    return { result: await result, ...left };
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

/** The window keeps its id over a reload, so that an agent finds it again. */
const WINDOW = 'genesis.window';
const TELL_MS = 700;

/** Connects a page to the host. Returns a function that closes the connection. With a view the page is a studio window, and the host also tells it about events. Null means that the connection ended. */
export function connectBridge(engine: Engine, token: string, view?: StudioView): () => void {
  const execute = createExecutor(engine, token, view, (upload, part) => send({ drawn: { upload, part } })), known = view ? sessionStorage.getItem(WINDOW) : null;
  const ws = new WebSocket(`ws://${location.host}/genesis/bridge?role=${view ? 'studio' : 'render'}&token=${token}${known ? `&window=${known}` : ''}`);
  const send = (m: object): void => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
  const changed = recoveryChanged();
  let timer = 0;
  // The host keeps a copy of unsaved edits, for a window that closes or stops.
  const tell = (): void => {
    if (!view) return;
    clearTimeout(timer); timer = 0;
    const { document } = engine, { unsaved } = view;
    if (!changed(document, unsaved, view.project ?? null, view.clean)) return;
    send({ state: { scene: document.name, title: document.title, unsaved }, ...(unsaved ? { recovery: { document, project: view.project ?? null, clean: view.clean, unsaved } } : {}) });
  };
  const front = (): void => send({ front: true });
  const ends = view ? [view.subscribe(() => { timer ||= window.setTimeout(tell, TELL_MS); })] : [];
  if (view) { addEventListener('focus', front); addEventListener('pointerdown', front, true); addEventListener('pagehide', tell); }
  ws.onopen = async () => { send({ ready: { ...engine.gpu.info, ...(await versions(engine)) } }); if (document.hasFocus()) front(); tell(); };
  ws.onmessage = async (e) => {
    const { event, data, id, method, params, notes } = JSON.parse(String(e.data)) as { event?: string; data?: unknown; id: string; method: string; params: never; notes?: CallNotes };
    if (event === 'window') { sessionStorage.setItem(WINDOW, String(data)); return; }
    if (event !== undefined) { view?.hear(event, data); return; }
    let reply: RpcResult, left: Omit<Outcome, 'result'> = {};
    try { const { result, ...rest } = await execute(method, params, notes); left = rest; reply = { ok: true, result }; } catch (error) { reply = { ok: false, diagnostics: toDiagnostics(error) }; }
    send({ id, reply, ...left });
  };
  ws.onclose = () => { for (const f of ends) f(); if (view) { removeEventListener('focus', front); removeEventListener('pointerdown', front, true); removeEventListener('pagehide', tell); } view?.hear(null); };
  return () => ws.close();
}
