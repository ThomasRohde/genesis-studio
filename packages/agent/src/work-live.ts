import type { CommandName } from './protocol.ts';

/** What a started agent does at this moment, in words for a person. The readers in `launch-read.ts` turn the stream of each program into these calls. */
export interface Act {
  readonly n: number; readonly kind: 'start' | 'think' | 'say' | 'tool' | 'wait' | 'retry'; readonly at: number;
  /** "Reading the scene" while it goes on, and "Read the scene" afterwards. */
  readonly text: string;
  /** Null while it goes on. */ readonly end: number | null;
  /** How far it is, such as "3 of 6". */ readonly note?: string;
  /** Why it did not work. The agent reads it too and repairs it, so this is no news for a person. */ readonly problem?: string;
  /** The person did not allow it, so it is no fault. */ readonly skipped?: true;
  /** It only looked something up. Several in a row share one line. */ readonly routine?: boolean;
  /** It failed again and again, so a person should look. */ readonly stuck?: true;
  /** The same thing several times in a row, or at once. */ readonly times?: number;
}
/** Code that the agent writes. */
export interface Typing { readonly path: string; /** The last lines. */ readonly code: string; readonly lines: number; /** It still comes in. */ readonly on: boolean }
export interface Live {
  /** Newest last. Those that go on have no end. */ readonly acts: readonly Act[]; readonly typing: Typing | null;
  /** What it thinks or says in its own words, the last part. */ readonly words: string | null;
  /** When the program gave its last sign. */ readonly sign: number;
}

type Input = Readonly<Record<string, unknown>>;
const file = (i: Input): string => (typeof i['path'] === 'string' && i['path'] ? i['path'].split('/').at(-1)! : 'a file');
const name = (x: unknown, otherwise: string): string => (typeof x === 'string' && x ? x : otherwise);
const same = (now: string, done: string) => (): readonly [string, string] => [now, done];
/** Now and afterwards, for every command that a started agent has. */
export const WORDS: Partial<Record<CommandName, (i: Input) => readonly [string, string]>> = {
  'host.status': same('Asking the studio how it is', 'Asked the studio how it is'),
  'scene.list': same('Looking through the scenes', 'Looked through the scenes'),
  'scene.open': (i) => [`Opening the scene ${name(i['scene'], '')}`.trim(), `Opened the scene ${name(i['scene'], '')}`.trim()],
  'scene.create': same('Building a scene', 'Built a scene'),
  'scene.get': same('Reading the scene', 'Read the scene'),
  'scene.edit': (i) => { const why = name(i['why'] ?? i['label'], ''); return why ? [`Changing the scene: ${why}`, `Changed the scene: ${why}`] : ['Changing the scene', 'Changed the scene']; },
  'scene.use': same('Choosing where to work', 'Chose where to work'),
  'scene.kept': same('Looking for unsaved scenes', 'Looked for unsaved scenes'),
  'scene.undo': same('Taking a change back', 'Took a change back'),
  'scene.redo': same('Bringing a change back', 'Brought a change back'),
  'scene.history': same('Reading what changed so far', 'Read what changed so far'),
  'scene.validate': same('Checking the scene for mistakes', 'Checked the scene for mistakes'),
  'scene.inspect': same('Measuring the scene', 'Measured the scene'),
  'camera.inspect': same('Checking what the camera sees', 'Checked what the camera sees'),
  'scene.save': same('Saving the scene', 'Saved the scene'),
  'production.compare': same('Comparing takes', 'Compared the takes'),
  'production.note': same('Writing on a film frame', 'Left a note on a film frame'),
  'production.propose': same('Making a separate take', 'Made a separate take'),
  'production.list': same('Finding films', 'Found the films'),
  'production.read': same('Reading the film and its direction', 'Read the film and its direction'),
  'production.create': same('Starting a film', 'Started a film'),
  'production.add': same('Adding a scene to the film', 'Added a scene to the film'),
  'mix.edit': same('Editing the soundtrack', 'Changed the soundtrack'),
  'mix.render': same('Mixing the soundtrack', 'Made a mix to listen to'),
  'sequence.plan': same('Checking which shots are ready', 'Checked the finished frames'),
  'sequence.render': same('Starting the sequence render', 'Started the sequence render'),
  'sequence.edit': same('Cutting the sequence', 'Changed the sequence'),
  'production.edit': same('Editing the film', 'Edited the film'),
  'production.checkpoint': same('Keeping a take', 'Kept a take'),
  'production.copy': same('Making a copy of the film', 'Made a separate copy of the film'),
  'project.list': same('Looking through the projects', 'Looked through the projects'),
  'project.versions': same('Looking through earlier versions', 'Looked through earlier versions'),
  'project.read': (i) => [`Reading the project ${name(i['name'], '')}`.trim(), `Read the project ${name(i['name'], '')}`.trim()],
  'source.list': same('Looking through the code', 'Looked through the code'),
  'source.read': (i) => [`Reading the code of ${file(i)}`, `Read the code of ${file(i)}`],
  'source.check': (i) => [`Checking the code of ${file(i)}`, `Checked the code of ${file(i)}`],
  'source.trial': (i) => [`Trying the code of ${file(i)}`, `Tried the code of ${file(i)}`],
  'source.guide': same('Reading how to write a generator', 'Read how to write a generator'),
  'scene.guide': same('Reading what makes a good scene', 'Read what makes a good scene'),
  'source.write': (i) => [`Trying the new code of ${file(i)} before it goes into the studio`, `Wrote the code of ${file(i)}`],
  'generators.list': same('Looking through the generators', 'Looked through the generators'),
  'generators.describe': (i) => [`Reading what ${name(i['id'], 'a generator')} can do`, `Read what ${name(i['id'], 'a generator')} can do`],
  'render.frame': (i) => { const at = typeof i['time'] === 'number' ? ` at ${+i['time'].toFixed(2)} s` : ''; return i['close'] ? [`Looking closely at one part of the picture${at}`, `Looked closely at one part of the picture${at}`] : [`Rendering a picture${at}, to look at it`, `Looked at a picture${at}`]; },
  'render.sheet': same('Rendering several pictures, to compare them', 'Compared several pictures'),
  'render.video': same('Starting a film', 'Started a film'),
  'web.save': same('Saving the scene as a web page', 'Saved the scene as a web page'),
  'film.reel': same('Putting films together', 'Put films together'),
  'job.pause': same('Pausing the film', 'Asked to pause the film'),
  'job.resume': same('Continuing the film', 'Put the film back in the queue'),
  'job.status': same('Asking how far the film is', 'Asked how far the film is'),
  'renders.verify': same('Checking the exported film', 'Checked the exported film'),
  'renders.list': same('Looking through the renders', 'Looked through the renders'),
  'sound.store': same('Generating a recording', 'Generated a recording'),
  'sound.import': same('Importing a recording', 'Imported a recording'),
  'sound.review': same('Preparing a review clip', 'Requested a review clip'),
  'sound.takes': same('Looking for alternate recordings', 'Checked available recordings'),
  'sound.remix': same('Mixing an alternate soundtrack', 'Made a comparison film'),
  'sound.list': same('Looking through the sounds', 'Looked through the sounds'),
  'sound.state': same('Reading how the sound stands', 'Read how the sound stands'),
  'sound.compose': same('Starting a new score', 'Started a new score'),
  'sound.begin': same('Beginning with the sound', 'Began with the sound'),
  'sound.work': same('Saying what comes next in the sound', 'Said what comes next in the sound'),
  'sound.set': same('Changing a sound', 'Changed a sound'),
  'sound.write': (i) => [`Writing the sound code of ${file(i)}`, `Wrote the sound code of ${file(i)}`],
  'sound.undo': same('Taking a change of the sound back', 'Took a change of the sound back'),
  'sound.measure': same('Measuring the sound', 'Measured the sound'),
  'sound.render': same('Rendering the sound', 'Rendered the sound'),
  'sound.listen': same('Asking you to listen', 'Asked you to listen'),
  'sound.wait': same('Waiting for you', 'Waited for you'),
  'sound.answer': same('Answering your note', 'Answered your note'),
  'work.state': same('Reading how the work stands', 'Read how the work stands'),
  'work.wait': same('Checking for notes', 'Checked for notes'),
  'work.begin': same('Taking your task', 'Took your task'),
  'work.say': same('Telling you what comes next', 'Told you what comes next'),
  'work.answer': same('Answering your note', 'Answered your note'),
  'work.picture': same('Looking at your picture', 'Looked at your picture'),
  'work.reject': same('Taking one of its own steps back', 'Took one of its own steps back'),
  'work.show': same('Asking you to look', 'Asked you to look'),
  'project.save': same('Saving a project', 'Saved a project'),
  'model.bring': same('Importing a 3D model', 'Imported a 3D model'),
  'model.list': same('Looking through your 3D models', 'Looked through your 3D models'),
  'studio.look': same('Looking at your window', 'Looked at your window'),
  'studio.show': same('Opening a view for you', 'Opened a view for you'),
  'studio.measure': same('Measuring the speed', 'Measured the speed'),
  'settings.get': same('Reading what it may do', 'Read what it may do'),
};
const WAITS = new Set(['work.wait', 'sound.wait']);
/** Commands with a whole file of code in `text`. */
const CODE = new Set(['source.write', 'source.check', 'source.trial', 'sound.write']);
/** scene_edit of an MCP server, or the same behind mcp__server__. */
const commandOf = (tool: string): string => tool.replace(/^mcp__.+?__/, '').replace('_', '.');
/** The words for a tool. */
function wordsFor(tool: string, input: Input): readonly [string, string] {
  if (tool === READS_TOOL) return ['Learning how the tools of the studio work', 'Learned how the tools of the studio work'];
  return WORDS[commandOf(tool) as CommandName]?.(input) ?? ['Using a tool of its own', 'Used a tool of its own'];
}
/** Antigravity reads the description of each tool from a file before it uses it. */
export const READS_TOOL = '@read';

/**
 * The texts at the top level of a JSON object that may still be incomplete. The last text may end in the middle, so code can
 * be shown while it is typed.
 */
export function fieldsOf(json: string): Record<string, string> {
  const out: Record<string, string> = {};
  let depth = 0, key: string | null = null;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') depth--; else if (c === ',' && depth === 1) key = null; else if (c === '"') {
      let e = i + 1;
      while (e < json.length && json[e] !== '"') { const step = json[e] !== '\\' ? 1 : json[e + 1] === 'u' ? 6 : 2; if (e + step > json.length) break; e += step; }
      if (depth === 1) {
        const whole = json[e] === '"';
        let text = '';
        try { text = JSON.parse(`"${json.slice(i + 1, e)}"`) as string; } catch { /* not JSON, so there is nothing to show */ }
        if (key !== null) { out[key] = text; key = null; } else if (whole) key = text; else break;
      }
      i = e;
    }
  }
  return out;
}
/** What went wrong, without codes and paths, from the answer of a tool. Undefined when it worked. */
export function problemIn(text: string, failed = false): string | undefined {
  const own = /^(?:Error: )?error \[[\w.-]+\]\s*(?:[^\s:]+:(?=\s))?\s*(.+)/.exec(text)?.[1];
  // A check answers with a list of what it found.
  const found = own ?? (/"severity":\s*"error"/.test(text) ? /"message":\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1]?.replace(/\\n.*/s, '').replace(/\\"/g, '"') : undefined) ?? (failed ? text.split('\n')[0] || 'It gave no reason.' : undefined);
  return found === undefined ? undefined : found.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
}

/** So many faults of the same thing in a row are no longer a way to an answer. */
const STUCK = 5;
/** The words of the host when a person has switched something off or said no. */
const REFUSED = /^(?:Permission not granted|the person has switched off)/;
const ROUTINE = /^(scene|source|generators|project|renders|model|settings|sound|production|sequence)\.(list|get|read|describe|versions|kept|history|inspect|state|takes|plan)$/;
const KEPT = 60, LINES = 60, WORDS_KEPT = 600, REST_MS = 120;
interface Open { readonly n: number; readonly kind: Act['kind']; readonly at: number; readonly tool?: string; json: string; input: Input; /** The input is complete, so the tool runs. */ runs: boolean; text?: string; note?: string }

/** Follows one run of a program. It always knows one thing that goes on, so the view never has to be silent. */
export class Watch {
  private readonly done: Act[] = [];
  private readonly open = new Map<string, Open>();
  private last = 0;
  private code: { path: string; text: string; on: boolean; of: string } | null = null;
  private words = '';
  /** Faults in a row, by the tool and the file. */
  private readonly faults = new Map<string, number>();
  private sign = Date.now();
  private timer: NodeJS.Timeout | null = null;
  private over = false;
  private readonly tell: (l: Live) => void;
  constructor(name: string, tell: (l: Live) => void) { this.tell = tell; this.begin('@', { kind: 'start', text: `Starting ${name}` }); }

  private begin(id: string, x: Pick<Open, 'kind'> & Partial<Open>): void { this.open.set(id, { n: ++this.last, at: Date.now(), json: '', input: {}, runs: false, ...x }); }
  /** The program gave a sign. The window hears about it a moment later, together with what else happens until then. */
  private moved(): void {
    this.sign = Date.now();
    if (this.timer || this.over) return;
    this.timer = setTimeout(() => { this.timer = null; this.tell(this.view()); }, REST_MS); this.timer.unref();
  }
  /** Thinking and talking end as soon as something else begins. They leave no line behind. */
  private quiet(kind?: Act['kind']): void { const x = this.open.get('@'); if (x && x.kind !== kind) { this.open.delete('@'); this.words = ''; } }
  /** Between two tools the program works out what to do next, also when it says nothing about it. */
  private idle(kind: 'think' | 'say' = 'think'): void { this.quiet(kind); if (!this.open.has('@') && this.open.size === 0) this.begin('@', { kind }); }

  ready(): void { this.idle(); this.moved(); }
  /** How far the start of the program is. */
  starting(note: string): void { const x = this.open.get('@'); if (x?.kind === 'start') { x.note = note; this.moved(); } }
  think(text: string): void { this.say('think', text); }
  talk(text: string): void { this.say('say', text); }
  /** How much it has thought so far, for a program that does not show its thoughts. Three words are about four tokens. */
  thought(tokens: number): void {
    this.idle('think');
    const x = this.open.get('@'), words = Math.round((tokens * 0.75) / 50) * 50;
    if (x?.kind === 'think' && words > 0) x.note = `about ${words.toLocaleString('en')} words so far`;
    this.moved();
  }
  /** The studio itself knows how far a tool is. `given` tells two calls of the same tool apart. */
  step(command: CommandName, given: Input, note: string): void {
    const all = [...this.open.values()].filter((x) => x.tool !== undefined && commandOf(x.tool) === command);
    const x = all.find((o) => o.runs && Object.entries(o.input).every(([k, v]) => JSON.stringify(given[k]) === JSON.stringify(v))) ?? all[0];
    if (x && x.note !== note) { x.note = note; this.moved(); }
  }
  /** While a tool runs, the tool is what counts. */
  private say(kind: 'think' | 'say', text: string): void { this.idle(kind); if (this.open.has('@')) this.words = (this.words + text).slice(-WORDS_KEPT); this.moved(); }
  /** The service did not answer, and the program tries again on its own. */
  retry(text: string): void { this.quiet(); this.begin('@', { kind: 'retry', text }); this.moved(); }
  /** The program begins to write the input of a tool. */
  call(id: string, tool: string): void {
    this.quiet();
    const command = commandOf(tool);
    this.begin(id, { kind: WAITS.has(command) ? 'wait' : 'tool', tool });
    if (CODE.has(command)) this.code = { path: '', text: '', on: true, of: id }; else this.code = null;
    this.moved();
  }
  /** More of the input, as JSON that is not complete yet. */
  type(id: string, part: string): void { const x = this.open.get(id); if (x) { x.json += part; this.moved(); } }
  /** The input is complete, and the tool runs now. */
  run(id: string, tool: string, input?: Input): void {
    if (!this.open.has(id)) this.call(id, tool);
    const x = this.open.get(id)!;
    x.input = input ?? this.parsed(x); x.runs = true;
    if (this.code?.of === id) this.code = { ...this.code, path: name(x.input['path'], ''), text: name(x.input['text'], ''), on: false };
    this.moved();
  }
  /** The tool answered. */
  end(id: string, problem?: string): void {
    const x = this.open.get(id);
    if (!x) return;
    this.open.delete(id);
    if (x.kind !== 'wait') {
      const command = commandOf(x.tool!), what = `${command} ${CODE.has(command) ? file(x.input) : ''}`, refused = problem !== undefined && REFUSED.test(problem), times = problem === undefined || refused ? 0 : (this.faults.get(what) ?? 0) + 1;
      if (times) this.faults.set(what, times); else if (!refused) this.faults.delete(what);
      const text = times && CODE.has(command) ? (times === 1 ? `The first try of ${file(x.input)} had a fault, repairing it` : `Try ${times} of ${file(x.input)} had a fault too, repairing it`) : wordsFor(x.tool!, x.input)[problem === undefined ? 1 : 0], before = this.done.at(-1);
      if (before && before.text === text && !before.problem && problem === undefined) this.done[this.done.length - 1] = { ...before, end: Date.now(), times: (before.times ?? 1) + 1 };
      else this.done.push({ n: x.n, kind: x.kind, at: x.at, text, ...(ROUTINE.test(command) ? { routine: true } : {}), end: Date.now(), ...(problem === undefined ? {} : { problem, ...(refused ? { skipped: true as const } : {}), ...(times >= STUCK ? { stuck: true as const } : {}) }) });
      if (this.done.length > KEPT) this.done.shift();
    }
    this.idle(); this.moved();
  }
  /** Any other sign of life. */
  pulse(): void { this.moved(); }
  /** The program is gone. */
  close(): void { this.over = true; if (this.timer) clearTimeout(this.timer); this.timer = null; this.open.clear(); this.code = null; this.words = ''; }

  private parsed(x: Open): Input { try { return JSON.parse(x.json || '{}') as Input; } catch { return fieldsOf(x.json); } }
  private wordsOf(x: Open): string {
    if (x.text !== undefined) return x.text;
    if (x.kind === 'think') return 'Thinking about the next step';
    if (x.kind === 'say') return 'Writing to you';
    if (x.runs || !CODE.has(commandOf(x.tool!))) return wordsFor(x.tool!, x.runs ? x.input : fieldsOf(x.json))[0];
    const { path } = fieldsOf(x.json);
    return path ? `Writing the code of ${file({ path })}` : 'Writing code';
  }
  private typing(): Typing | null {
    const c = this.code;
    if (!c) return null;
    const { path, text } = c.on ? { path: '', text: '', ...fieldsOf(this.open.get(c.of)?.json ?? '') } : c, lines = text.split('\n');
    return text ? { path, code: lines.slice(-LINES).join('\n'), lines: lines.length, on: c.on } : null;
  }
  view(): Live {
    const all = [...this.open.values()].map((x): Act => ({ n: x.n, kind: x.kind, at: x.at, text: this.wordsOf(x), end: null, ...(x.note === undefined ? {} : { note: x.note }) }));
    // Some programs read six files at once. That is one line.
    const now: Act[] = [];
    for (const a of all) { const i = now.findIndex((b) => b.text === a.text && b.note === a.note); if (i < 0) now.push(a); else now[i] = { ...now[i], times: (now[i].times ?? 1) + 1 }; }
    return { acts: [...this.done, ...now], typing: this.typing(), words: this.words.trim() || null, sign: this.sign };
  }
}

/** Keep decisions and problems separate, even between two runs of ordinary reads. */
export function compactActivity(done: readonly Act[]): Act[] {
  const rows: Act[] = [];
  for (const a of done) {
    const last = rows.at(-1);
    if (!last?.routine || last.problem || !a.routine || a.problem) { rows.push(a); continue; }
    const count = (last.times ?? 1) + (a.times ?? 1);
    rows[rows.length - 1] = { ...last, end: a.end, times: count, text: 'Inspected project details' };
  }
  return rows;
}
