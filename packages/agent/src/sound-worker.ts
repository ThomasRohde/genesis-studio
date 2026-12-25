import { mixDown, measure, networkOf, partsOf, planOf, renderVoice, encodeWav, stageOf, type Measured, type Network, type Plan, type Soundtrack } from '@genesis/sound';
import { createLibrary, VOICES } from '@genesis/library';
import { Cooker, standInModel } from '@genesis/runtime';
import { GenesisError, refsOf, toDiagnostics, type EventStream, type GeneratorRegistry, type NodeRef, type SceneDocument } from '@genesis/sdk';

/**
 * Runs the sound code of a scene in a process of its own, without a GPU, network, child processes or the right to write a
 * file. The host starts it, hands it one job and reads one answer: four bytes with the length of the JSON, the JSON, then a WAV if one was asked for.
 */
export interface SoundJob {
  readonly scene: string;
  /** The open scene of the studio, when somebody changed it. Otherwise the source file counts. */
  readonly document?: SceneDocument;
  /** Another scene with the same mechanisms, such as the vertical film. Its cameras and times count. */
  readonly film?: string;
  /** Render this plan instead of the code, such as the state before a round of work. */
  readonly plan?: Plan;
  readonly wav?: boolean; readonly only?: string;
}
export interface SoundReport { readonly network?: Network; readonly plan: Plan; readonly mix: Measured; readonly sounds: Readonly<Record<string, Measured>> }

/**
 * Only the mechanisms that report events, the cameras, and what they need. Nothing else of the picture is made.
 * A simulation needs the graphics card, so a generator that knows its events without one takes its place.
 */
export function audible(scene: SceneDocument, registry: GeneratorRegistry): SceneDocument {
  const doc: SceneDocument = { ...scene, nodes: scene.nodes.map((n) => { const [id, major] = n.generator.split('@'), voice = VOICES[id]; return voice ? { ...n, generator: major ? `${voice}@${major}` : voice } : n; }) };
  const speaks = doc.nodes.filter((n) => n.enabled !== false && Object.values(registry.resolve(n.generator).outputs).some((o) => o.type === 'events')), keep = new Set<string>();
  const add = (id: string): void => { if (keep.has(id)) return; keep.add(id); const n = doc.nodes.find((x) => x.id === id); if (n) for (const r of refsOf(n)) add(r.node); };
  for (const n of speaks) add(n.id);
  for (const s of doc.shots) add(s.camera.node);
  const shown = speaks.flatMap((n): NodeRef[] => Object.entries(registry.resolve(n.generator).outputs).filter(([, o]) => o.type === 'scene').slice(0, 1).map(([name]) => ({ node: n.id, output: name })));
  // A scene in which only the camera speaks still has to show something, or it cannot be cooked.
  if (!shown.length) for (const r of doc.output) add(r.node);
  const output = shown.length ? shown : doc.output;
  return { ...doc, nodes: doc.nodes.filter((n) => keep.has(n.id)), output, ...(doc.tracks ? { tracks: doc.tracks.filter((t) => keep.has(t.node)) } : {}) };
}

export async function work(job: SoundJob): Promise<{ report: SoundReport; wav: Uint8Array | null }> {
  let plan = job.plan, network: Network | undefined;
  if (!plan) {
    const load = async (path: string): Promise<unknown> => ((await import(new URL(`../../../scenes/${path}`, import.meta.url).href)) as { default?: unknown }).default;
    const track = (await load(`sound/${job.scene}/index.ts`)) as Soundtrack | undefined, doc = job.document ?? ((await load(`${job.film ?? job.scene}.scene.ts`)) as SceneDocument);
    if (!track || !Array.isArray(track.sounds)) throw new GenesisError({ severity: 'error', code: 'sound.export', message: `scenes/sound/${job.scene}/index.ts must export its soundtrack as default` });
    partsOf(track);
    const registry = createLibrary(), stage = stageOf(await new Cooker(registry, null, standInModel).cook(audible(doc, registry)), doc);
    plan = planOf(track, stage); network = networkOf(track, stage.stream as (n: string) => EventStream | undefined, stage.value);
  }
  const p = plan, voices = new Map(p.voices.map((v) => [v.id, renderVoice(v, p)])), all = mixDown(p, voices);
  if (job.only !== undefined && !voices.has(job.only)) throw new GenesisError({ severity: 'error', code: 'sound.unknown', message: `there is no sound "${job.only}"`, hint: `sounds: ${[...voices.keys()].join(', ')}` });
  const report: SoundReport = { ...(network ? { network } : {}), plan: p, mix: measure(all), sounds: Object.fromEntries(p.voices.map((v) => [v.id, measure(mixDown(p, voices, v.id))])) };
  return { report, wav: job.wav ? encodeWav(job.only === undefined ? all : mixDown(p, voices, job.only)) : null };
}

if (process.argv[2] === '--job') {
  // Sound code may print, but the answer has the output for itself.
  console.log = console.info = console.debug = console.warn = console.error;
  const parts: Buffer[] = [];
  for await (const c of process.stdin) parts.push(c as Buffer);
  let answer: object, wav: Uint8Array | null = null;
  try { const r = await work(JSON.parse(Buffer.concat(parts).toString('utf8')) as SoundJob); answer = { ok: true, report: r.report }; wav = r.wav; } catch (e) { answer = { ok: false, diagnostics: toDiagnostics(e) }; }
  const json = Buffer.from(JSON.stringify(answer)), size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  process.stdout.write(Buffer.concat([size, json, wav ?? Buffer.alloc(0)]));
}
