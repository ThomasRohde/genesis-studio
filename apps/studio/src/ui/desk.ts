import { GenesisError, SURFACE_WGSL, toDiagnostics } from '@genesis/sdk';
import { createCheck, shaders, shadersVersion } from '../code/compiler.ts';
import { explain, type Fix } from '../code/explain.ts';
import { connectLanguage } from '../code/language.ts';
import { Lens } from '../code/lens.ts';
import { LANGUAGE, monaco, OPTIONS } from '../code/monaco.ts';
import { digitsOf, edited, showValue, turnable, writeNumber, type Digits } from '../code/probe.ts';
import { subjectAt, type Subject } from '../code/subject.ts';
import { placeIn, templateAt, templates, toFile } from '../code/templates.ts';
import { runTrial, type Problem, type TrialBundle } from './sandbox.ts';
import { linesOf, type Change, type Place } from './place.ts';
import type { Session } from './session.ts';
import { dragNumbers, type Turner } from './turn.ts';
import { shadersOf } from './shader.ts';

export interface FileInfo { readonly path: string; readonly writable: boolean; readonly bytes: number; readonly generators: readonly string[] }
/** One open file. Its text, cursor and undo steps stay while another file or view is in front. */
export interface Sheet { readonly path: string; readonly writable: boolean; disk: string; base: string; /** Windows line ends in the file, which a save keeps. */ readonly crlf: boolean; readonly model: monaco.editor.ITextModel; view: monaco.editor.ICodeEditorViewState | null; dirty: boolean }
/** Something wrong in the file in front. The studio's own words stand beside those of the compiler. */
export interface Finding extends Problem { readonly from: number; readonly to: number; readonly fix?: Fix }
type Kept = { path: string; base: string; text: string }[];
const KEPT = 'genesis.drafts', OPEN = 'genesis.open', TEACH = 'genesis.explanations';
/** After this long without a key, a click or the wheel, the editor follows the agent again. */
const BUSY = 20_000;
const said = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.split('\n')[0]}${d.hint ? `. ${d.hint.replace(/^./, (c) => c.toUpperCase())}` : ''}`).join(' ');

/** Files, drafts and checks of one window. The views only show it, so closing them loses nothing. */
export class Desk implements Turner {
  readonly s: Session;
  readonly lens: Lens;
  files: readonly FileInfo[] = [];
  readonly sheets = new Map<string, Sheet>();
  /** Open files in the order of their tabs. */
  tabs: readonly string[] = [];
  now: Sheet | null = null;
  status = '';
  busy = false;
  /** Set when something needs a decision first. */
  ask: 'render' | 'conflict' | 'close' | null = null;
  live: boolean;
  teach = localStorage.getItem(TEACH) !== 'off';
  subject: Subject | null = null;
  /** The value that colours the picture. Its place in the text moves with the edits. */
  shown: { readonly scene: string; readonly sheet: Sheet; readonly mark: string; readonly name: string; readonly type: string; readonly parts: number } | null = null;
  /** Why the last value cannot be shown. */
  shownWhy = '';
  /** A number that is being dragged. */
  private turning: { readonly sheet: Sheet; now: Digits; value: number } | null = null;
  /** The number that somebody drags right now. */
  get turned(): number | null { return this.turning?.value ?? null; }
  private showing = 0;
  /** A place of the agent that waits, because a person works in the editor. */
  held: Place | null = null;
  /** The file in which the last place was not found. */
  missing: string | null = null;
  /** The marked lines of the last place. */
  private marked: { readonly sheet: Sheet; readonly ids: string[] } | null = null;
  /** When a person last used the editor, and a file that only the agent opened. */
  private touched = -Infinity;
  private visit: string | null = null;
  private asked = 0;
  /** A click in Files can precede the initial shader scan or an earlier read. The last choice wins. */
  private opening = 0;
  /** The changes that the front file shows now. */
  private changes: { readonly of: readonly Change[] | undefined; readonly sheet: Sheet; readonly ids: string[] } | null = null;
  /** The picture does not show the chosen value yet. */
  preparing = false;
  /** The text that the shown value was last made from. */
  private shownText = '';
  /** Files with a shader inside, and those whose shader is in the picture now. */
  readonly withShader = new Map<string, string>();
  private editor: monaco.editor.IStandaloneCodeEditor | null = null;
  private fromShader: readonly Finding[] = [];
  private fromHost: readonly Finding[] = [];
  private round = 0;
  private timers = { check: 0, inspect: 0, subject: 0 };
  private seenShaders = -1;
  private running: { from: object | null; size: number; files: readonly string[] } = { from: null, size: -1, files: [] };
  private readonly hear = new Set<() => void>();
  private started: Promise<void> | null = null;
  /** The drafts of the last visit are back. Until then they stay where they are, also when the window loads again. */
  private restored = false;

  constructor(s: Session) {
    this.s = s; this.live = !s.lostBefore;
    this.lens = new Lens(createCheck(() => s.engine.gpu.device), shaders, shadersVersion, SURFACE_WGSL);
    addEventListener('pagehide', () => {
      if (!this.restored) return;
      sessionStorage.setItem(KEPT, JSON.stringify([...this.sheets.values()].filter((x) => x.dirty).map((x) => ({ path: x.path, base: x.base, text: x.model.getValue() })) satisfies Kept));
      sessionStorage.setItem(OPEN, JSON.stringify({ tabs: this.tabs, now: this.now?.path ?? null }));
    });
    import.meta.hot?.on('vite:afterUpdate', () => void this.refresh());
    connectLanguage((m) => { const x = [...this.sheets.values()].find((y) => y.model === m); return x ? { lens: this.lens, disk: x.disk, teach: this.teach, findings: x === this.now ? this.problems : [] } : null; });
    s.subscribe(() => { if (s.wanted && this.editor) void this.follow(); if (this.editor && this.changes?.of !== (this.now && s.changes.get(this.now.path))) this.markChanges(); if (this.shown && this.shown.scene !== s.document.name) this.hide(); if (this.seenShaders !== shadersVersion()) { clearTimeout(this.timers.inspect); this.timers.inspect = window.setTimeout(() => void this.inspect(), 300); } });
  }
  listen(f: () => void): () => void { this.hear.add(f); return () => { this.hear.delete(f); }; }
  redraw(): void { this.s.unsavedFiles = [...this.sheets.values()].filter((x) => x.dirty).length; this.s.views.count('problems', this.problems.filter((p) => p.severity === 'error').length); for (const f of this.hear) f(); }
  /** The compiler's findings first. The host sees the same mistakes later and with fewer words. */
  get problems(): readonly Finding[] { return [...this.fromShader, ...this.fromHost.filter((p) => !this.fromShader.some((q) => q.line === p.line && p.where !== undefined))]; }

  // ---------------------------------------------------------------- files
  /** Loads the list of files once, with the drafts of the last visit. */
  begin(): Promise<void> {
    return (this.started ??= (async () => {
      try {
        this.files = await this.s.call<FileInfo[]>('source.list', {});
        const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Kept, last = JSON.parse(sessionStorage.getItem(OPEN) ?? '{"tabs":[],"now":null}') as { tabs: string[]; now: string | null };
        for (const k of kept) { const x = await this.load(k.path); if (x?.writable) { x.base = k.base; x.model.setValue(k.text); } }
        const exists = (p: string | null): p is string => this.files.some((f) => f.path === p);
        this.tabs = [...new Set([...last.tabs, ...kept.map((k) => k.path), ...this.tabs])].filter(exists);
        sessionStorage.removeItem(KEPT); this.restored = true;
        this.redraw(); // Make the files searchable while the shader scan runs.
        const look = this.findShaders();
        let first = this.s.wanted ? this.pathOf(this.s.wanted) : null; first ??= (exists(last.now) ? last.now : this.tabs[0] ?? null);
        // A shader of the picture says more about the studio than the list of its scenes.
        if (!first) { await look; first = this.inPicture()[0] ?? this.fileOf(this.s.selected) ?? this.files[0].path; }
        if (this.opening === 0) await this.go(first);
      } catch (e) { this.status = said(e); this.started = null; this.redraw(); }
    })());
  }
  private async findShaders(): Promise<void> {
    await Promise.all(this.files.filter((f) => f.writable).map(async (f) => { try { const { text } = await this.s.call<{ text: string }>('source.read', { path: f.path }); if (templates(text).length) this.withShader.set(f.path, text.replaceAll('\r\n', '\n')); } catch { /* A file that cannot be read is simply not marked. */ } }));
    this.redraw();
  }
  /** Files whose shaders run in the open scene. */
  inPicture(): readonly string[] {
    const { cooked } = this.s, from = cooked?.scene ?? null;
    if (this.running.from !== from || this.running.size !== this.withShader.size) {
      const all = from ? shadersOf(from).map((x) => x.wgsl) : [], own = new Set(this.s.document.nodes.map((n) => this.fileOf(n.id)?.replace(/\.ts$/, '.wgsl.ts')));
      this.running = { from, size: this.withShader.size, files: [...this.withShader].filter(([path, text]) => own.has(path) || templates(text).some((t) => all.some((x) => placeIn(text, t, x)))).map(([path]) => path) };
    }
    return this.running.files;
  }
  fileOf(node: string | null): string | null {
    const n = this.s.document.nodes.find((x) => x.id === node), id = n?.generator.split('@')[0];
    return this.files.find((f) => id && f.generators.includes(id))?.path ?? this.files.find((f) => f.path === `scenes/${this.s.document.name}.scene.ts`)?.path ?? null;
  }
  private async load(path: string): Promise<Sheet | null> {
    const open = this.sheets.get(path);
    if (open) return open;
    try {
      const r = await this.s.call<{ text: string; hash: string; writable: boolean }>('source.read', { path }), disk = r.text.replaceAll('\r\n', '\n'), again = this.sheets.get(path);
      if (again) return again;
      const model = monaco.editor.createModel(disk, LANGUAGE, monaco.Uri.file(path));
      model.setEOL(monaco.editor.EndOfLineSequence.LF);
      const x: Sheet = { path, writable: r.writable, disk, base: r.hash, crlf: r.text.includes('\r\n'), model, view: null, dirty: false };
      model.onDidChangeContent(() => { x.dirty = model.getValue() !== x.disk; if (this.now === x) { this.ask = null; if (!this.turning) this.later(); } this.redraw(); });
      this.sheets.set(path, x);
      return x;
    } catch (e) { this.status = said(e); this.redraw(); return null; }
  }
  async go(path: string, at?: { line: number; column?: number }): Promise<void> {
    const opening = ++this.opening, x = await this.load(path);
    if (!x || this.opening !== opening) return;
    if (this.now !== x) {
      if (this.now && this.editor) this.now.view = this.editor.saveViewState();
      this.now = x; this.fromHost = []; this.fromShader = []; this.ask = null; this.status = ''; this.subject = null;
      if (!this.tabs.includes(path)) this.tabs = [...this.tabs, path];
      this.present();
      void this.check();
    }
    if (at && this.editor) { const p = { lineNumber: at.line, column: at.column ?? 1 }; this.editor.setPosition(p); this.editor.revealPositionInCenter(p); this.editor.focus(); }
    this.redraw();
  }
  pathOf(p: Place): string | null { return p.file ?? (p.node ? this.fileOf(p.node) : null); }
  /** Shows the place that another view or the agent asked for, or keeps it behind a button. */
  async follow(anyway = false): Promise<void> {
    const p = (anyway && this.held) || this.s.wanted;
    if (!p) return;
    await this.begin();
    if (!anyway && this.s.wanted !== p) return;
    if (!anyway) this.s.wanted = null;
    const busy = this.turning !== null || this.ask !== null || (this.now?.dirty ?? false) || performance.now() - this.touched < BUSY;
    if (p.by === 'agent' && !anyway && busy) { this.held = p; this.redraw(); return; }
    this.held = null; this.missing = null;
    const path = this.pathOf(p), round = ++this.asked, before = this.now, visited = this.visit;
    if (!path) { this.redraw(); return; }
    const known = this.tabs.includes(path);
    if (!this.files.some((f) => f.path === path)) try { this.files = await this.s.call<FileInfo[]>('source.list', {}); } catch { /* The next line says what is wrong with the file. */ }
    await this.go(path);
    const x = this.now;
    if (round !== this.asked || x?.path !== path) return;
    let at = linesOf(p, x.model.getValue());
    // The agent may have written the passage a moment ago.
    if (!x.dirty && p.find && !x.model.getValue().includes(p.find)) { await this.refresh(); if (round !== this.asked || this.now !== x) return; at = linesOf(p, x.model.getValue()); }
    this.unmark();
    if (at) {
      this.marked = { sheet: x, ids: x.model.deltaDecorations([], [{ range: new monaco.Range(at.from, 1, at.to, 1), options: { isWholeLine: true, className: 'shown-place', linesDecorationsClassName: 'shown-place-edge' } }]) };
      this.editor?.revealLinesInCenterIfOutsideViewport(at.from, at.to);
      if (p.by === 'person') this.editor?.setPosition({ lineNumber: at.from, column: x.model.getLineFirstNonWhitespaceColumn(at.from) || 1 });
    } else if (p.find || p.line !== undefined) this.missing = path;
    if (p.focus) this.editor?.focus();
    // Following an agent through many files leaves one tab, not many.
    if (visited && visited !== path && before?.path === visited && !before.dirty && this.shown?.sheet !== before) await this.close(visited);
    this.visit = p.by === 'agent' && (!known || visited === path) ? path : null;
    this.redraw();
  }
  /** Lays the marks of changes over the front file. The old text is drawn and never becomes part of the file. */
  private markChanges(): void {
    const x = this.now, old = this.changes;
    if (old && !old.sheet.model.isDisposed()) old.sheet.model.deltaDecorations(old.ids, []);
    if (!x) { this.changes = null; return; }
    const of = this.s.changes.get(x.path), m = x.model;
    const fits = (of ?? []).filter((c) => c.line >= 1 && c.line <= m.getLineCount() && c.to > c.from && m.getLineContent(c.line).slice(c.from - 1, c.to - 1) === c.now);
    this.changes = { of, sheet: x, ids: m.deltaDecorations([], fits.map((c) => ({ range: new monaco.Range(c.line, c.from, c.line, c.to), options: { inlineClassName: 'change-now', ...(c.was ? { before: { content: c.was, inlineClassName: 'change-was', inlineClassNameAffectsLetterSpacing: true } } : {}), overviewRuler: { color: '#c9a45c', position: monaco.editor.OverviewRulerLane.Left }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } }))) };
  }
  stay(): void { this.held = null; this.missing = null; this.redraw(); }
  private unmark(): void { const m = this.marked; this.marked = null; if (m && !m.sheet.model.isDisposed()) m.sheet.model.deltaDecorations(m.ids, []); }
  /** A person used the editor. */
  private touch(): void { this.touched = performance.now(); this.visit = null; }
  async close(path: string, drop = false): Promise<void> {
    const x = this.sheets.get(path);
    if (x?.dirty && !drop) { await this.go(path); this.ask = 'close'; this.redraw(); return; }
    if (x && this.shown?.sheet === x) this.hide();
    const i = this.tabs.indexOf(path);
    this.tabs = this.tabs.filter((t) => t !== path); this.sheets.delete(path);
    if (this.now === x) { this.now = null; this.editor?.setModel(null); this.fromHost = []; this.fromShader = []; this.ask = null; this.subject = null; this.s.dropDraft(); const next = this.tabs[Math.min(i, this.tabs.length - 1)]; if (next) await this.go(next); }
    x?.model.dispose(); this.redraw();
  }

  // ---------------------------------------------------------------- the editor in the page
  mount(parent: HTMLElement): () => void {
    const e = monaco.editor.create(parent, { ...OPTIONS, model: null });
    this.editor = e;
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void this.save());
    e.onDidChangeCursorPosition((c) => {
      this.shownWhy = ''; this.point();
      const file = this.now?.path, { line, file: old } = this.s.codeAt ?? {};
      if (file && (c.source === 'mouse' || c.source === 'keyboard') && (old !== file || line !== c.position.lineNumber)) { this.s.codeAt = { file, line: c.position.lineNumber }; this.s.changed(); }
    });
    for (const k of ['wheel', 'pointerdown', 'keydown'] as const) parent.addEventListener(k, () => this.touch(), { capture: true, passive: true });
    e.onDidFocusEditorText(() => { this.s.write('code'); });
    dragNumbers(e, parent, this);
    this.present();
    void this.begin().then(() => this.refresh()).then(() => this.follow());
    return () => { if (this.now) this.now.view = e.saveViewState(); if (this.editor === e) this.editor = null; e.dispose(); };
  }
  private present(): void {
    const e = this.editor, x = this.now;
    if (!e || !x) return;
    e.setModel(x.model); e.updateOptions({ readOnly: !x.writable, readOnlyMessage: { value: 'This file is part of the engine and can only be read here.' } });
    if (x.view) e.restoreViewState(x.view);
    this.markChanges(); this.mark(); this.point();
  }
  /** Looks up the word under the cursor for the Explain view. */
  private point(): void {
    if (this.turning) return;
    clearTimeout(this.timers.subject);
    this.timers.subject = window.setTimeout(async () => {
      const x = this.now, at = this.editor?.getPosition();
      if (!x || !at || x.model.isDisposed()) return;
      const version = x.model.getVersionId(), found = await subjectAt(this.lens, x.model.getValue(), x.disk, x.model.getOffsetAt(at));
      // Between two words the last explanation stays, so it can be read while typing.
      if (this.now !== x || x.model.isDisposed() || version !== x.model.getVersionId() || !found) return;
      this.subject = found; this.redraw();
    }, 90);
  }
  // ---------------------------------------------------------------- values in the picture
  /** Colours the picture with a value of the file in front. */
  async show(v: NonNullable<Subject['value']>): Promise<void> {
    const x = this.now;
    if (!x) return;
    const old = this.shown, a = x.model.getPositionAt(v.from), b = x.model.getPositionAt(v.to);
    if (old && !old.sheet.model.isDisposed()) old.sheet.model.deltaDecorations([old.mark], []);
    const [mark] = x.model.deltaDecorations([], [{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), options: { className: 'shown-value', stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } }]);
    this.shown = { scene: this.s.document.name, sheet: x, mark, name: v.text, type: '', parts: 1 }; this.shownWhy = ''; this.preparing = true; this.redraw();
    this.s.views.show('picture');
    await this.reshow();
  }
  hide(why = ''): void {
    const { shown } = this;
    this.showing++; this.preparing = false; this.shown = null; this.shownWhy = why;
    if (shown && !shown.sheet.model.isDisposed()) shown.sheet.model.deltaDecorations([shown.mark], []);
    this.s.hideValue(); this.redraw();
  }
  /** Makes the copy that reports the value again, because the text or the scene changed. */
  private async reshow(knob: Digits | null = null, value = 0): Promise<void> {
    const { shown } = this, round = ++this.showing, stale = (): boolean => round !== this.showing || !this.shown;
    if (!shown || !this.s.cooked) return;
    const { model } = shown.sheet, range = model.getDecorationRange(shown.mark);
    if (!range || range.isEmpty()) { this.hide('The value is gone from the code.'); return; }
    const from = model.getOffsetAt(range.getStartPosition()), to = model.getOffsetAt(range.getEndPosition()), text = model.getValue();
    const programs = shadersOf(this.s.cooked.scene), made = await showValue(this.lens, text, shown.sheet.disk, { from, to }, programs, knob);
    if (stale()) return;
    if ('why' in made) { this.hide(made.why); return; }
    this.shown = { ...shown, name: text.slice(from, to), type: made.type, parts: made.parts };
    // The knob has to reach shapes too, whose surface comes from the program itself.
    const wrong = await this.s.lay({ shown: made.programs, parts: made.parts, programs: knob && turnable(text, shown.sheet.disk, knob, programs) }, knob ? this.turning?.value ?? value : 0, stale);
    if (stale()) return;
    this.preparing = false;
    if (wrong) this.hide(`The value cannot be drawn. ${wrong}`); else { this.s.valueShown = { name: this.shown!.name, type: made.type, stop: () => this.hide() }; this.redraw(); }
  }

  // ---------------------------------------------------------------- numbers that follow the mouse
  numberAt(at: number): Digits | null {
    const x = this.now, t = x && templateAt(x.model.getValue(), at);
    if (!x || !x.writable || !t) return null;
    const text = x.model.getValue();
    let from = at, to = at; while (from > t.from && /[\w.]/.test(text[from - 1])) from--; while (to < t.to && /[\w.]/.test(text[to])) to++;
    return to > from ? digitsOf(text.slice(from, to), from) : null;
  }
  /** Starts a drag. The number in the text changes at once, the picture follows when its shader is ready. */
  grab(d: Digits): boolean {
    const x = this.now;
    if (!x?.writable) return false;
    clearTimeout(this.timers.check); clearTimeout(this.timers.inspect); this.round++;
    const turn = (this.turning = { sheet: x, now: d, value: d.value }), text = x.model.getValue(), programs = this.live && this.s.cooked && !this.fromShader.some((p) => p.severity === 'error') ? turnable(text, x.disk, d, shadersOf(this.s.cooked.scene)) : null;
    x.model.pushStackElement();
    if (programs) void (this.shown ? this.reshow(d, d.value).then(() => null) : this.s.lay({ programs }, d.value, () => this.turning !== turn)).then((wrong) => { if (this.turning === turn && !wrong && this.s.turning) this.s.turn(turn.value); });
    return true;
  }
  drag(value: number): void {
    const t = this.turning;
    if (!t || t.sheet.model.isDisposed()) return;
    const text = writeNumber(t.now, value), { model } = t.sheet, a = model.getPositionAt(t.now.from), b = model.getPositionAt(t.now.to);
    t.value = Number.parseFloat(text);
    if (model.getValue().slice(t.now.from, t.now.to) === text) return;
    model.pushEditOperations(null, [{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), text }], () => null);
    t.now = { ...t.now, to: t.now.from + text.length };
    this.s.turn(t.value);
  }
  /** The text holds the number from here on, so the usual checks and the draft take over. */
  release(): void {
    const t = this.turning;
    if (!t) return;
    this.turning = null; if (!t.sheet.model.isDisposed()) t.sheet.model.pushStackElement();
    if (this.now === t.sheet) { this.point(); void this.check(); }
    this.redraw();
  }
  setTeach(on: boolean): void { this.teach = on; localStorage.setItem(TEACH, on ? 'on' : 'off'); this.mark(); this.redraw(); }

  // ---------------------------------------------------------------- checks
  private later(): void {
    clearTimeout(this.timers.check); clearTimeout(this.timers.inspect);
    this.timers.inspect = window.setTimeout(() => void this.inspect(), 130); this.timers.check = window.setTimeout(() => void this.check(), 450);
  }
  setLive(on: boolean): void { this.live = on; if (!on) this.s.dropDraft(); this.redraw(); void this.check(); }
  /** Asks the compiler of the browser about every shader in the file. It takes a few milliseconds, so it follows the typing. */
  private async inspect(): Promise<boolean> {
    const x = this.now;
    if (!x || x.model.isDisposed()) return true;
    const text = x.model.getValue(), version = x.model.getVersionId(), found: Finding[] = [];
    this.seenShaders = shadersVersion();
    try {
      for (const t of templates(text)) {
        const s = await this.lens.look(text, x.disk, t.from, t);
        for (const c of (s && (await this.lens.complaints(s))) ?? []) {
          const from = toFile(s!.shader, c.from), to = toFile(s!.shader, c.to), why = explain(c, s!.shader.text, s!.outline), a = why.fix && toFile(s!.shader, why.fix.from), b = why.fix && toFile(s!.shader, why.fix.to);
          // Something that is missing is missing behind the last word, not in front of the next one.
          const start = a != null && why.fix!.from === why.fix!.to ? a - 1 : from ?? t.from, stop = Math.max(a != null && why.fix!.from === why.fix!.to ? a : to ?? 0, start + 1), place = x.model.getPositionAt(start), end = x.model.getPositionAt(stop);
          found.push({ severity: c.severity, message: c.message.split('\n')[0], from: start, to: stop, line: place.lineNumber, column: place.column, endLine: end.lineNumber, endColumn: end.column, ...(why.say ? { say: why.say } : {}), ...(why.fix && a != null && b != null ? { fix: { ...why.fix, from: a, to: b } } : {}) });
        }
      }
    } catch (e) { console.warn('the shader could not be read', e); return true; }
    if (this.now !== x || x.model.isDisposed() || version !== x.model.getVersionId()) return true;
    this.fromShader = found; this.mark(); this.redraw();
    if (this.shown?.sheet === x && !this.turning && !found.some((f) => f.severity === 'error') && this.shownText !== text) { this.shownText = text; void this.reshow(); }
    return !found.some((f) => f.severity === 'error');
  }
  async check(): Promise<void> {
    const x = this.now, round = ++this.round, stale = (): boolean => round !== this.round || this.now !== x;
    if (!x) return;
    const text = x.model.getValue(), errors = (p: readonly Problem[]): boolean => p.some((q) => q.severity === 'error');
    this.busy = true; this.redraw();
    try {
      const [types, sound] = await Promise.all([this.s.call<Problem[]>('source.check', { path: x.path, text }), this.inspect()]);
      if (stale()) return;
      this.report(types);
      if (errors(types) || !sound) { this.status = ''; return; }
      if (!x.writable || text === x.disk) { this.s.dropDraft(); this.status = x.writable ? 'Saved. No problems.' : 'This file is part of the engine and can only be read here.'; return; }
      const bundle = await this.s.call<TrialBundle | { diagnostics: Problem[] }>('source.trial', { path: x.path, text });
      if (stale()) return;
      if ('diagnostics' in bundle) { this.report([...types, ...bundle.diagnostics]); return; }
      const trial = await runTrial(bundle, this.s.document);
      if (stale()) return;
      this.report([...types, ...trial.problems]);
      if (errors(trial.problems)) { this.status = ''; return; }
      // A simulation does not run in the trial, but its shaders can still be compared with those in the picture.
      const programs = trial.skipped.length && this.s.cooked ? new Map([...edited(text, x.disk, shadersOf(this.s.cooked.scene)), ...trial.programs]) : trial.programs;
      const shader = await this.s.tryDraft(programs, text, this.live);
      if (stale()) return;
      this.report([...types, ...trial.problems, ...shader]);
      this.status = errors(shader) ? '' : this.s.drafted ? 'No problems. The picture shows your shader. Save to keep it.' : `No problems. ${this.s.untouched ? 'No shader of the open scene changed. Save to use the new code.' : 'Save to see it in the picture.'}${trial.skipped.length ? ' The simulation is tried when you save.' : ''}`;
    } catch (e) { if (!stale()) this.status = said(e); } finally { if (round === this.round) { this.busy = false; this.redraw(); } }
  }
  private report(list: readonly Problem[]): void {
    const m = this.now?.model;
    this.fromHost = list.map((p) => {
      if (!m || p.line === undefined) return { ...p, from: 0, to: 0 };
      const start = m.validatePosition({ lineNumber: p.line, column: p.column ?? 1 }), end = p.endLine !== undefined ? m.validatePosition({ lineNumber: p.endLine, column: p.endColumn ?? 1 }) : { lineNumber: start.lineNumber, column: m.getLineMaxColumn(start.lineNumber) };
      return { ...p, line: start.lineNumber, column: start.column, endLine: end.lineNumber, endColumn: end.column, from: m.getOffsetAt(start), to: m.getOffsetAt(end) };
    });
    this.mark(); this.redraw();
  }
  private mark(): void {
    const m = this.now?.model;
    if (!m || m.isDisposed()) return;
    monaco.editor.setModelMarkers(m, 'genesis', this.problems.filter((p) => p.line !== undefined).map((p) => ({ severity: p.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning, message: [p.message, this.teach ? p.say : undefined, p.hint].filter(Boolean).join('\n'), startLineNumber: p.line!, startColumn: p.column ?? 1, endLineNumber: p.endLine ?? p.line!, endColumn: p.endColumn ?? 1 })));
  }
  jump(p: Finding): void { if (this.now && p.line !== undefined) { this.s.views.show('code'); void this.go(this.now.path, { line: p.line, column: p.column ?? 1 }); } }
  apply(f: Fix): void {
    const x = this.now;
    if (!x || !x.writable) return;
    this.replace(x, f.from, f.to, f.text); this.editor?.focus();
  }
  /** Changes the text as one step that Undo takes back. */
  private replace(x: Sheet, from: number, to: number, text: string): void {
    const a = x.model.getPositionAt(from), b = x.model.getPositionAt(to);
    x.model.pushStackElement(); x.model.pushEditOperations(null, [{ range: { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }, text }], () => null); x.model.pushStackElement();
  }

  // ---------------------------------------------------------------- the file on disk
  /** Follows files that changed on disk, unless there are edits of our own. */
  async refresh(): Promise<void> {
    const x = this.now;
    if (!x || !this.s.token) return;
    try {
      const r = await this.s.call<{ text: string; hash: string }>('source.read', { path: x.path });
      if (r.hash === x.base || this.now !== x) return;
      if (x.dirty) { this.ask = 'conflict'; this.redraw(); return; }
      this.take(x, r.text, r.hash);
    } catch (e) { this.status = said(e); this.redraw(); }
  }
  private take(x: Sheet, text: string, hash: string): void { x.disk = text.replaceAll('\r\n', '\n'); x.base = hash; this.replace(x, 0, x.model.getValueLength(), x.disk); x.dirty = false; this.ask = null; if (this.now === x) this.markChanges(); this.redraw(); void this.check(); }
  async settle(way: 'theirs' | 'mine'): Promise<void> {
    const x = this.now;
    if (!x) return;
    try {
      const r = await this.s.call<{ text: string; hash: string }>('source.read', { path: x.path });
      if (way === 'theirs') this.take(x, r.text, r.hash); else { x.base = r.hash; x.disk = r.text.replaceAll('\r\n', '\n'); x.dirty = x.model.getValue() !== x.disk; this.ask = null; await this.save(); }
    } catch (e) { this.status = said(e); this.redraw(); }
  }
  revert(): void { const x = this.now; if (x) this.replace(x, 0, x.model.getValueLength(), x.disk); }
  /** Only a person's own key or click comes here. */
  async save(evenDuringRender = false): Promise<void> {
    const x = this.now;
    if (!x || !x.writable || !x.dirty) return;
    const text = x.model.getValue();
    try {
      if (!evenDuringRender && (await this.s.call<{ jobs: { state: string }[] }>('host.status', {})).jobs.some((j) => j.state === 'running')) { this.ask = 'render'; this.redraw(); return; }
      const r = await this.s.call<{ hash: string }>('source.write', { path: x.path, text: x.crlf ? text.replaceAll('\n', '\r\n') : text, base: x.base });
      x.disk = text; x.base = r.hash; x.dirty = x.model.getValue() !== text; this.ask = null; this.status = 'Saved.';
      if (templates(text).length) this.withShader.set(x.path, text);
      void this.check();
    } catch (e) { if (e instanceof GenesisError && e.diagnostics[0].code === 'source.conflict') this.ask = 'conflict'; else this.status = said(e); }
    this.redraw();
  }
}
const desks = new WeakMap<Session, Desk>();
export function deskOf(s: Session): Desk { let d = desks.get(s); if (!d) desks.set(s, (d = new Desk(s))); return d; }
