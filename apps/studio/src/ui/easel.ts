import type { Fix } from '../code/explain.ts';
import { explainFault, offsetOf, pieces, spotOf } from '../code/js.ts';
import { monaco, OPTIONS, TSL, WGSL } from '../code/monaco.ts';
import { digitsOf, writeNumber, type Digits } from '../code/probe.ts';
import { connectTsl, listing, tslAt, type Listing, type TslSubject } from '../code/tsl-language.ts';
import { EXAMPLES, FRESH } from '../sketch/examples.ts';
import type { Fault, Made, Order, Report, Shader, Showing, Spot } from '../sketch/report.ts';
import type { Session } from './session.ts';
import { dragNumbers, type Turner } from './turn.ts';

export interface Note { readonly severity: 'error' | 'warning'; readonly message: string; readonly say?: string; readonly fix?: Fix; readonly from: number; readonly to: number; readonly line?: number }
interface Kept { now: string; mine: { id: string; name: string }[]; texts: Record<string, string>; /** Sketches that gave no answer. They only run when somebody presses Run. */ hung: string[] }
const KEPT = 'genesis.sketches', TRIED = 'genesis.sketch.tried', EMPTY: Shader = { text: '', from: [] };
/** A sketch that gives no answer for so long has a loop without an end. */
const PATIENCE = 9000;
const isText = (x: unknown): x is string => typeof x === 'string', isList = (x: unknown): x is readonly unknown[] => Array.isArray(x);
/** Text from the frame. A hover shows it between backticks, so it must not hold one. */
const tame = (x: unknown, most: number): string => String(x).slice(0, most).replaceAll('`', '');
const namesOf = (x: unknown): string[] => (isList(x) ? x.filter((n): n is string => isText(n) && /^\w{1,60}$/.test(n)).slice(0, 3000) : []);

/** Sketches of this browser, the closed-off frame that runs them, and what it reports. The views only show it. */
export class Easel implements Turner {
  readonly s: Session;
  private readonly kept: Kept;
  private readonly models = new Map<string, monaco.editor.ITextModel>();
  private readonly hear = new Set<() => void>();
  private editor: monaco.editor.IStandaloneCodeEditor | null = null; private reader: monaco.editor.IStandaloneCodeEditor | null = null;
  private readonly result = monaco.editor.createModel('', WGSL);
  private frame: HTMLIFrameElement | null = null; private box: HTMLElement | null = null;
  state: 'closed' | 'starting' | 'running' | 'stopped' = 'closed'; /** Why nothing runs. */ why = '';
  private began = 0; playing = true; ms = 0; share = 1; busy = false;
  names: readonly string[] = []; methods: readonly string[] = []; notes: readonly Note[] = [];
  private made: readonly Made[] = []; private ran = ''; private shaders = { vertex: EMPTY, fragment: EMPTY }; private list: Listing = { text: '', from: [], margin: [] };
  whole = false; subject: TslSubject | null = null; showing: Showing | null = null; shown: { readonly name: string; readonly mark: string } | null = null;
  private count = 0; private sent: { id: number; text: string; at: number } | null = null; private again = false; private turning: { now: Digits; value: number } | null = null;
  private timers: Record<string, number> = {}; private lines: string[] = []; private from: string[] = [];

  constructor(s: Session) {
    this.s = s;
    let k: Partial<Kept> = {}; try { k = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<Kept>; } catch { /* Nothing kept that can be read. */ }
    this.kept = { now: k.now ?? EXAMPLES[0].id, mine: k.mine ?? [], texts: k.texts ?? {}, hung: k.hung ?? [] };
    // Still marked, so the window went away while it ran.
    const tried = localStorage.getItem(TRIED); if (tried) { localStorage.removeItem(TRIED); this.hangs(tried); }
    if (!this.all.some((x) => x.id === this.kept.now)) this.kept.now = EXAMPLES[0].id;
    addEventListener('pagehide', () => this.keep());
    addEventListener('message', (e) => { if (this.frame && e.source === this.frame.contentWindow && e.origin === this.origin) this.listen_(e.data as Report); });
    setInterval(() => { if (this.sent && performance.now() - this.sent.at > PATIENCE && document.visibilityState === 'visible') this.stop('The sketch gave no answer and was stopped. Look for a loop without an end, then run it again.', true); else if (this.state === 'starting' && performance.now() - this.began > 25_000) this.stop('The page for sketches did not answer. The studio\'s host is probably older than this editor. Stop it with "host.stop", then open the studio again.'); }, 1000);
    connectTsl((m) => (m === this.model ? { teach: this.teach, made: this.fresh, names: this.names, methods: this.methods, findings: this.notes } : null));
  }
  /** Another one for each frame. Chrome puts equal names into one process, where a sketch that hangs would block the next. */
  private origin = '';
  /** The switch of the Code view counts here too. */
  get teach(): boolean { return localStorage.getItem('genesis.explanations') !== 'off'; }
  setTeach(on: boolean): void { localStorage.setItem('genesis.explanations', on ? 'on' : 'off'); this.mark(); this.redraw(); }
  listen(f: () => void): () => void { this.hear.add(f); return () => { this.hear.delete(f); }; }
  redraw(): void { for (const f of this.hear) f(); }

  // ---------------------------------------------------------------- sketches
  get mine(): readonly { readonly id: string; readonly name: string }[] { return this.kept.mine; }
  get all(): readonly { readonly id: string; readonly name: string }[] { return [...EXAMPLES, ...this.kept.mine]; }
  get now(): { readonly id: string; readonly name: string } { return this.all.find((x) => x.id === this.kept.now)!; }
  private original(id: string): string { return EXAMPLES.find((x) => x.id === id)?.text ?? FRESH; }
  get own(): boolean { return this.kept.mine.some((x) => x.id === this.kept.now); }
  get edited(): boolean { return !this.own && this.kept.now in this.kept.texts; }
  get model(): monaco.editor.ITextModel {
    const { id } = this.now; let m = this.models.get(id);
    if (!m) {
      m = monaco.editor.createModel(this.kept.texts[id] ?? this.original(id), TSL); m.setEOL(monaco.editor.EndOfLineSequence.LF); this.models.set(id, m);
      const model = m; m.onDidChangeContent(() => {
        const text = model.getValue(); if (text === this.original(id) && !this.kept.mine.some((x) => x.id === id)) delete this.kept.texts[id]; else this.kept.texts[id] = text;
        clearTimeout(this.timers.keep); this.timers.keep = window.setTimeout(() => this.keep(), 400);
        if (model === this.model) { if (this.turning) this.run(); else this.later(); this.redraw(); }
      });
    }
    return m;
  }
  private keep(): void { try { localStorage.setItem(KEPT, JSON.stringify(this.kept)); } catch { this.why = 'This browser has no room left to keep the sketch.'; } }
  go(id: string): void {
    if (!this.all.some((x) => x.id === id)) return;
    this.hide(); this.kept.now = id; this.keep(); this.notes = []; this.subject = null; this.made = []; this.ran = '';
    this.present(); if (this.box && (this.state === 'stopped' || this.kept.hung.includes(id))) this.open(); else this.run();
    this.redraw();
  }
  add(): void {
    let n = 1; while (this.kept.mine.some((x) => x.name === `Sketch ${n}`)) n++;
    const id = `own-${Date.now().toString(36)}`; this.kept.mine.push({ id, name: `Sketch ${n}` }); this.kept.texts[id] = FRESH; this.go(id); this.editor?.focus();
  }
  rename(name: string): void { const x = this.kept.mine.find((y) => y.id === this.kept.now); if (x && name.trim()) { x.name = name.trim().slice(0, 60); this.keep(); this.redraw(); } }
  remove(): void {
    const { id } = this.now;
    if (!this.own) return;
    this.kept.mine = this.kept.mine.filter((x) => x.id !== id); this.go(this.kept.mine.at(-1)?.id ?? EXAMPLES[0].id);
    delete this.kept.texts[id]; this.models.get(id)?.dispose(); this.models.delete(id); this.keep(); this.redraw();
  }
  /** Brings the example back as it was. Undo returns to the edited text. */
  reset(): void { const m = this.model; m.pushStackElement(); m.pushEditOperations(null, [{ range: m.getFullModelRange(), text: this.original(this.now.id) }], () => null); m.pushStackElement(); }

  // ---------------------------------------------------------------- the frame
  mountFrame(box: HTMLElement): () => void {
    this.box = box;
    this.open(); this.redraw();
    return () => { this.box = null; this.drop(); this.state = 'closed'; this.redraw(); };
  }
  private hangs(id: string): void { if (!this.kept.hung.includes(id)) { this.kept.hung.push(id); this.keep(); } }
  /** Starts the sketch, unless it gave no answer the last time. */
  private open(): void { if (this.kept.hung.includes(this.kept.now)) this.stop('This sketch gave no answer the last time, so it waits. Change it, then run it.'); else this.start(); }
  private drop(): void { this.frame?.remove(); this.frame = null; this.sent = null; this.again = false; this.busy = false; this.showing = null; }
  start(): void {
    if (!this.box) { this.s.views.show('sketch-picture'); return; }
    this.drop(); this.origin = `http://s${Math.random().toString(36).slice(2, 9)}.localhost:${location.port}`;
    const f = this.box.ownerDocument.createElement('iframe');
    // The origin is another one than that of the studio, so `allow-same-origin` gives the sketch nothing of ours. It needs it for WebGPU.
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin'); f.referrerPolicy = 'no-referrer'; f.title = 'Picture of the sketch'; f.src = `${this.origin}/sketch`;
    this.frame = f; this.began = performance.now(); this.state = 'starting'; this.why = ''; this.box.append(f); this.redraw();
  }
  stop(why = 'Stopped.', hung = false): void {
    // Whoever presses Stop because nothing happens means the same.
    if (hung || (this.sent && performance.now() - this.sent.at > 2500)) this.hangs(this.kept.now);
    clearTimeout(this.timers.tried); localStorage.removeItem(TRIED); this.drop(); this.state = 'stopped'; this.why = why; this.redraw();
  }
  play(on: boolean): void { this.playing = on; this.tell({ do: 'play', on }); this.redraw(); }
  private tell(o: Order): void { this.frame?.contentWindow?.postMessage(o, this.origin); }
  private later(): void { clearTimeout(this.timers.run); this.timers.run = window.setTimeout(() => this.run(), 220); }
  /** Hands the text to the frame. While it is at work only the newest text waits. */
  run(): void {
    clearTimeout(this.timers.run);
    if (this.state !== 'running') return;
    if (this.sent) { this.again = true; return; }
    const text = this.model.getValue(); this.again = false; this.busy = true;
    localStorage.setItem(TRIED, this.kept.now); clearTimeout(this.timers.tried);
    this.sent = { id: ++this.count, text, at: performance.now() };
    this.tell({ do: 'run', id: this.sent.id, code: text, show: this.spotShown() }); this.redraw();
  }
  /** Everything here was made by a page that runs foreign code, so it is checked and only ever shown as text. */
  private listen_(r: Report): void {
    if (typeof r !== 'object' || r === null) return;
    if (r.is === 'ready' && this.state === 'starting') { this.names = namesOf(r.names); this.methods = namesOf(r.methods); this.state = 'running'; if (!this.playing) this.tell({ do: 'play', on: false }); this.run(); }
    else if (r.is === 'beat') { this.ms = Number(r.ms) || 0; this.share = Number(r.share) || 1; for (const f of this.ticks) f(); return; }
    else if (r.is === 'showing') { const x = r.showing; this.showing = x && this.shown ? { type: tame(x.type, 20), low: Number(x.low), high: Number(x.high), found: !!x.found, here: isList(x.here) ? x.here.slice(0, 4).map(Number) : null } : null; }
    else if (r.is === 'ran' && r.id === this.sent?.id) {
      const shader = (x: Shader): Shader => (isText(x?.text) && isList(x.from) ? { text: x.text.slice(0, 400_000), from: x.text.split('\n').map((_, i) => (isList(x.from[i]) ? x.from[i].map(Number).slice(0, 200) : [])) } : EMPTY);
      this.made = (isList(r.made) ? r.made : []).filter((m) => typeof m === 'object' && m !== null).slice(0, 4000).map((m) => ({ line: Number(m.line), column: Number(m.column), type: tame(m.type, 40), wgsl: tame(m.wgsl, 600), stage: m.stage === 'vertex' ? 'vertex' : 'fragment' }));
      this.shaders = { vertex: shader(r.vertex), fragment: shader(r.fragment) }; this.ran = this.sent.text; this.write();
    } else if (r.is === 'fault') {
      if (this.sent && r.id !== this.sent.id) return;
      const text = this.sent?.text ?? this.model.getValue(); this.sent = null; this.busy = false;
      // The mark stays until the first pictures are drawn, in case the graphics driver stops.
      clearTimeout(this.timers.tried); this.timers.tried = window.setTimeout(() => { localStorage.removeItem(TRIED); if (this.kept.hung.includes(this.kept.now)) { this.kept.hung = this.kept.hung.filter((x) => x !== this.kept.now); this.keep(); } }, 1500);
      const faults = (isList(r.faults) ? r.faults : []).filter((f) => typeof f === 'object' && f !== null).slice(0, 20) as Fault[];
      if (text === this.model.getValue()) this.notes = faults.map((f) => { const x = explainFault({ message: String(f.message).slice(0, 2000), severity: f.severity === 'warning' ? 'warning' : 'error', ...(Number(f.line) > 0 ? { line: Number(f.line), ...(Number(f.column) > 0 ? { column: Number(f.column) } : {}) } : {}) }, text, this.names, this.methods); return { ...x, severity: f.severity === 'warning' ? 'warning' : 'error', ...(x.to > 0 ? { line: spotOf(text, x.from).line } : {}) }; });
      this.mark(); this.point();
      if (this.again) { this.run(); return; }
    } else return;
    this.redraw();
  }
  /** Called when the time of a picture is known, which is too often to draw the views again. */
  readonly ticks = new Set<() => void>();
  /** Nodes with their places, as long as the text is still the one that ran. */
  private get fresh(): readonly Made[] { return this.ran === this.model.getValue() ? this.made : []; }

  // ---------------------------------------------------------------- the editor
  mount(parent: HTMLElement): () => void {
    const e = monaco.editor.create(parent, { ...OPTIONS, language: TSL, model: null, ariaLabel: 'TSL sketch', readOnly: false });
    this.editor = e; this.s.write('sketch');
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => { this.keep(); });
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => { if (this.state === 'running') this.run(); else this.start(); });
    e.onDidFocusEditorText(() => this.s.write('sketch'));
    e.onDidChangeCursorPosition(() => this.point());
    dragNumbers(e, parent, this);
    this.present();
    return () => { if (this.editor === e) this.editor = null; e.dispose(); };
  }
  private present(): void { this.editor?.setModel(this.model); this.lines = []; this.mark(); this.point(); }
  private mark(): void {
    const m = this.model, at = (o: number): monaco.Position => m.getPositionAt(o);
    monaco.editor.setModelMarkers(m, 'sketch', this.notes.filter((n) => n.to > n.from).map((n) => ({ severity: n.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning, message: [n.message, this.teach ? n.say : undefined].filter(Boolean).join('\n'), startLineNumber: at(n.from).lineNumber, startColumn: at(n.from).column, endLineNumber: at(n.to).lineNumber, endColumn: at(n.to).column })));
  }
  private point(): void {
    const at = this.editor?.getPosition();
    if (!at || this.turning) return;
    const found = tslAt(this.model.getValue(), this.model.getOffsetAt(at), this.fresh);
    if (found) this.subject = found;
    this.beside(at.lineNumber); this.redraw();
  }
  jump(n: Note): void { this.s.views.show('sketch'); const p = this.model.getPositionAt(n.from); this.editor?.setPosition(p); this.editor?.revealPositionInCenterIfOutsideViewport(p); this.editor?.focus(); }
  apply(f: Fix): void {
    const m = this.model, a = m.getPositionAt(f.from), b = m.getPositionAt(f.to);
    m.pushStackElement(); m.pushEditOperations(null, [{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), text: f.text }], () => null); m.pushStackElement(); this.editor?.focus();
  }

  // ---------------------------------------------------------------- the shader beside it
  mountReader(parent: HTMLElement): () => void {
    const e = monaco.editor.create(parent, { ...OPTIONS, language: WGSL, model: this.result, readOnly: true, domReadOnly: true, ariaLabel: 'Generated WGSL', wordWrap: 'on', wrappingIndent: 'deepIndent', renderLineHighlight: 'none', lineNumbers: (n) => this.list.margin[n - 1] ?? '', lineNumbersMinChars: 4, folding: false, hover: { enabled: 'off' as never } });
    this.reader = e;
    e.onMouseDown((m) => { const line = m.target.position?.lineNumber, from = line ? this.list.from[line - 1] : undefined; if (from?.length) this.back(from); });
    this.beside(this.editor?.getPosition()?.lineNumber ?? 0);
    return () => { if (this.reader === e) { this.reader = null; this.from = []; } e.dispose(); };
  }
  setWhole(on: boolean): void { this.whole = on; this.write(); this.redraw(); }
  private write(): void { this.list = listing(this.shaders.vertex, this.shaders.fragment, this.whole); this.from = []; if (this.result.getValue() !== this.list.text) this.result.setValue(this.list.text); this.beside(this.editor?.getPosition()?.lineNumber ?? 0); }
  /** Lights up the lines of WGSL that a line of the sketch became. */
  private beside(line: number): void {
    const hit = this.list.from.flatMap((f, i) => (f.includes(line) ? [i + 1] : [])), e = this.reader;
    if (!e) return;
    this.from = this.result.deltaDecorations(this.from, hit.map((n) => ({ range: new monaco.Range(n, 1, n, 1), options: { isWholeLine: true, className: 'same-line', marginClassName: 'same-line' } })));
    if (hit.length) e.revealLineInCenterIfOutsideViewport(hit[0]);
  }
  /** The other way: the lines of the sketch behind a line of WGSL. */
  private back(from: readonly number[]): void {
    const m = this.model; this.lines = m.deltaDecorations(this.lines, from.filter((n) => n >= 1 && n <= m.getLineCount()).map((n) => ({ range: new monaco.Range(n, 1, n, 1), options: { isWholeLine: true, className: 'same-line' } })));
    clearTimeout(this.timers.lines); this.timers.lines = window.setTimeout(() => { if (!m.isDisposed()) this.lines = m.deltaDecorations(this.lines, []); }, 2500);
    this.editor?.revealLineInCenterIfOutsideViewport(from[0]);
  }

  // ---------------------------------------------------------------- values and numbers
  show(s: TslSubject): void {
    if (!s.made) return;
    const m = this.model, a = offsetOf(m.getValue(), s.made), b = pieces(m.getValue()).find((x) => x.from === a)?.to ?? a + 1, p = m.getPositionAt(a), q = m.getPositionAt(b);
    if (this.shown) m.deltaDecorations([this.shown.mark], []);
    const [mark] = m.deltaDecorations([], [{ range: new monaco.Range(p.lineNumber, p.column, q.lineNumber, q.column), options: { className: 'shown-value', stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } }]);
    this.shown = { name: s.name, mark }; this.showing = null; this.s.views.show('sketch-picture');
    this.tell({ do: 'show', at: { line: s.made.line, column: s.made.column } }); this.redraw();
  }
  hide(): void { if (!this.shown) return; this.model.deltaDecorations([this.shown.mark], []); this.shown = null; this.showing = null; this.tell({ do: 'show', at: null }); this.redraw(); }
  private spotShown(): Spot | null { const r = this.shown && this.model.getDecorationRange(this.shown.mark); if (this.shown && (!r || r.isEmpty())) { this.shown = null; this.showing = null; return null; } return r ? { line: r.startLineNumber, column: r.startColumn } : null; }

  get turned(): number | null { return this.turning?.value ?? null; }
  numberAt(at: number): Digits | null { const t = pieces(this.model.getValue()).find((x) => x.kind === 'number' && x.from <= at && x.to >= at), d = t ? digitsOf(t.text, t.from) : null; return d && { ...d, whole: false, places: d.places }; }
  grab(d: Digits): boolean { this.turning = { now: d, value: d.value }; this.model.pushStackElement(); return true; }
  drag(value: number): void {
    const t = this.turning, m = this.model;
    if (!t) return;
    // JavaScript has one kind of number, so 2 may become 2.5.
    const text = writeNumber({ ...t.now, places: Math.max(t.now.places, Math.abs(t.now.value) < 10 ? 2 : 1), whole: false, tail: '' }, value).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''), a = m.getPositionAt(t.now.from), b = m.getPositionAt(t.now.to);
    t.value = Number.parseFloat(text);
    if (m.getValue().slice(t.now.from, t.now.to) === text) return;
    m.pushEditOperations(null, [{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), text }], () => null);
    t.now = { ...t.now, to: t.now.from + text.length };
  }
  release(): void { if (!this.turning) return; this.turning = null; this.model.pushStackElement(); this.point(); }
}
const easels = new WeakMap<Session, Easel>();
export function easelOf(s: Session): Easel { let e = easels.get(s); if (!e) easels.set(s, (e = new Easel(s))); return e; }
