import type { JSX } from 'preact';
import { useEffect, useReducer, useRef } from 'preact/hooks';
import { basicSetup } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { setDiagnostics, type Diagnostic as Mark } from '@codemirror/lint';
import { EditorState, type Extension, type Text } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { GenesisError, toDiagnostics } from '@genesis/sdk';
import { useSession } from './parts.tsx';
import { runTrial, type Problem, type TrialBundle } from './sandbox.ts';
import type { Session } from './session.ts';

interface FileInfo { readonly path: string; readonly writable: boolean; readonly bytes: number; readonly generators: readonly string[] }
/** One open file. It keeps its text, cursor and undo steps while another file or panel is in front. */
interface Sheet { readonly path: string; readonly writable: boolean; disk: string; base: string; /** Windows line ends in the file, which a save keeps. */ crlf: boolean; state: EditorState }
type Kept = { path: string; base: string; text: string }[];
const KEPT = 'genesis.drafts';

const look: Extension = [
  EditorView.theme({
    '&': { height: '100%', backgroundColor: '#1d1d1d', color: '#dedede', fontSize: '12.5px' }, '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'Consolas, "Cascadia Mono", monospace', lineHeight: '1.5', scrollbarColor: '#4a4a4a transparent' }, '.cm-content': { caretColor: '#fff' }, '.cm-cursor': { borderLeftColor: '#fff' },
    '.cm-gutters': { backgroundColor: '#1d1d1d', color: '#6a6a6a', border: 'none' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#262626' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#4a4a4a' }, '.cm-selectionMatch': { backgroundColor: '#3a3a3a' }, '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: '#555', color: 'inherit' },
    '.cm-lintRange-error, .cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--alarm)', textUnderlineOffset: '3px' }, '.cm-lintRange-warning': { textDecorationStyle: 'dotted' },
    '.cm-tooltip, .cm-panels': { backgroundColor: '#303030', color: '#ececec', border: '1px solid #444' }, '.cm-diagnostic': { borderLeft: '3px solid var(--alarm)', padding: '4px 10px' }, '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#555', color: '#fff' },
    '.cm-foldPlaceholder': { backgroundColor: '#3a3a3a', border: 'none', color: '#aaa' }, '.cm-searchMatch': { backgroundColor: '#5a5a5a' }, '.cm-panel input, .cm-panel button': { height: '24px' },
  }, { dark: true }),
  syntaxHighlighting(HighlightStyle.define([
    { tag: [t.comment], color: '#7d7d7d', fontStyle: 'italic' }, { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword], color: '#fff', fontWeight: '600' },
    { tag: [t.string, t.special(t.string)], color: '#b9b9b9' }, { tag: [t.number, t.bool, t.null], color: '#fff' }, { tag: [t.typeName, t.propertyName], color: '#cfcfcf' }, { tag: [t.punctuation, t.operator], color: '#9a9a9a' },
  ])),
];

const said = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.split('\n')[0]}${d.hint ? `. ${d.hint.replace(/^./, (c) => c.toUpperCase())}` : ''}`).join(' ');

/** Files, drafts and checks of one window. The panel only shows it, so closing the panel loses nothing. */
class Desk {
  readonly s: Session;
  files: readonly FileInfo[] = [];
  readonly sheets = new Map<string, Sheet>();
  now: Sheet | null = null;
  problems: readonly Problem[] = [];
  status = '';
  busy = false;
  /** Set when a save needs a decision first. */
  ask: 'render' | 'conflict' | null = null;
  live: boolean;
  view: EditorView | null = null;
  private round = 0;
  private timer = 0;
  private redraw: () => void = () => undefined;

  constructor(s: Session) {
    this.s = s; this.live = !s.lostBefore;
    addEventListener('pagehide', () => { this.stow(); sessionStorage.setItem(KEPT, JSON.stringify([...this.sheets.values()].filter((x) => this.dirty(x)).map((x) => ({ path: x.path, base: x.base, text: x.state.doc.toString() })) satisfies Kept)); });
    import.meta.hot?.on('vite:afterUpdate', () => void this.refresh());
  }
  dirty(x: Sheet): boolean { return x.state.doc.toString() !== x.disk; }
  private stow(): void { if (this.now && this.view) this.now.state = this.view.state; }

  /** Puts the editor into the page. Returns what takes it out again. */
  mount(parent: HTMLElement, redraw: () => void): () => void {
    this.redraw = redraw;
    this.view = new EditorView({ parent, state: this.now?.state ?? EditorState.create({ extensions: [look, EditorState.readOnly.of(true)] }) });
    void this.begin();
    return () => { this.stow(); this.view?.destroy(); this.view = null; this.redraw = () => undefined; };
  }
  private async begin(): Promise<void> {
    if (this.files.length) { void this.refresh(); return; }
    try {
      this.files = await this.s.call<FileInfo[]>('source.list', {});
      const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Kept;
      sessionStorage.removeItem(KEPT);
      for (const k of kept) { const x = await this.load(k.path); if (x?.writable) { x.base = k.base; x.state = this.fresh(k.text, true); } }
      await this.go(kept[0]?.path ?? this.fileOf(this.s.selected) ?? this.files[0].path);
    } catch (e) { this.status = said(e); this.redraw(); }
  }
  fileOf(node: string | null): string | null {
    const n = this.s.document.nodes.find((x) => x.id === node), id = n?.generator.split('@')[0];
    return this.files.find((f) => id && f.generators.includes(id))?.path ?? this.files.find((f) => f.path === `scenes/${this.s.document.name}.scene.ts`)?.path ?? null;
  }
  private fresh(text: string, writable: boolean): EditorState {
    return EditorState.create({ doc: text, extensions: [
      keymap.of([{ key: 'Mod-s', run: () => { void this.save(); return true; } }]), basicSetup, javascript({ typescript: true }), look, EditorState.readOnly.of(!writable), EditorState.tabSize.of(2),
      EditorView.updateListener.of((u) => { if (u.docChanged) { this.stow(); this.ask = null; this.later(); this.redraw(); } }),
    ] });
  }
  private async load(path: string): Promise<Sheet | null> {
    const open = this.sheets.get(path);
    if (open) return open;
    try {
      const r = await this.s.call<{ text: string; hash: string; writable: boolean }>('source.read', { path }), disk = r.text.replaceAll('\r\n', '\n');
      const x: Sheet = { path, writable: r.writable, disk, base: r.hash, crlf: r.text.includes('\r\n'), state: this.fresh(disk, r.writable) };
      this.sheets.set(path, x);
      return x;
    } catch (e) { this.status = said(e); this.redraw(); return null; }
  }
  async go(path: string): Promise<void> {
    this.stow();
    const x = await this.load(path);
    if (!x) return;
    this.now = x; this.problems = []; this.ask = null; this.status = '';
    this.view?.setState(x.state);
    this.redraw();
    void this.check();
  }
  /** Follows files that changed on disk, unless there are edits of our own. */
  async refresh(): Promise<void> {
    const x = this.now;
    if (!x || !this.s.token) return;
    try {
      const r = await this.s.call<{ text: string; hash: string }>('source.read', { path: x.path });
      if (r.hash === x.base || this.now !== x) return;
      if (this.dirty(x)) { this.ask = 'conflict'; this.redraw(); return; }
      this.take(x, r.text, r.hash);
    } catch (e) { this.status = said(e); this.redraw(); }
  }
  private take(x: Sheet, text: string, hash: string): void {
    x.disk = text.replaceAll('\r\n', '\n'); x.base = hash; this.ask = null;
    if (this.now === x && this.view) this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: x.disk } }); else x.state = this.fresh(x.disk, x.writable);
    this.stow(); this.redraw(); void this.check();
  }
  async settle(way: 'theirs' | 'mine'): Promise<void> {
    const x = this.now;
    if (!x) return;
    try {
      const r = await this.s.call<{ text: string; hash: string }>('source.read', { path: x.path });
      if (way === 'theirs') this.take(x, r.text, r.hash); else { x.base = r.hash; x.disk = r.text.replaceAll('\r\n', '\n'); this.ask = null; await this.save(); }
    } catch (e) { this.status = said(e); this.redraw(); }
  }
  revert(): void { const x = this.now; if (x && this.view) this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: x.disk } }); }

  // ---------------------------------------------------------------- checks
  private later(): void { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.check(), 450); }
  setLive(on: boolean): void { this.live = on; if (!on) this.s.dropDraft(); this.redraw(); void this.check(); }
  async check(): Promise<void> {
    const x = this.now, round = ++this.round, stale = (): boolean => round !== this.round || this.now !== x;
    if (!x) return;
    const text = x.state.doc.toString(), errors = (p: readonly Problem[]): boolean => p.some((q) => q.severity === 'error');
    this.busy = true; this.redraw();
    try {
      const types = (await this.s.call<Problem[]>('source.check', { path: x.path, text })) as readonly Problem[];
      if (stale()) return;
      this.report(types);
      if (errors(types)) { this.status = ''; return; }
      if (!x.writable || text === x.disk) { this.s.dropDraft(); this.status = x.writable ? 'Saved. No problems.' : 'This file is part of the engine and can only be read here.'; return; }
      const bundle = await this.s.call<TrialBundle | { diagnostics: Problem[] }>('source.trial', { path: x.path, text });
      if (stale()) return;
      if ('diagnostics' in bundle) { this.report([...types, ...bundle.diagnostics]); return; }
      const trial = await runTrial(bundle, this.s.document);
      if (stale()) return;
      this.report([...types, ...trial.problems]);
      if (errors(trial.problems)) { this.status = ''; return; }
      const shader = await this.s.tryDraft(trial.programs, text, this.live);
      if (stale()) return;
      this.report([...types, ...trial.problems, ...shader]);
      this.status = errors(shader) ? '' : this.s.drafted ? 'No problems. The picture shows your shader. Save to keep it.' : `No problems. ${this.s.untouched ? 'No shader of the open scene changed. Save to use the new code.' : 'Save to see it in the picture.'}${trial.skipped.length ? ' The simulation is tried when you save.' : ''}`;
    } catch (e) { if (!stale()) this.status = said(e); } finally { if (round === this.round) { this.busy = false; this.redraw(); } }
  }
  private report(list: readonly Problem[]): void {
    this.problems = list;
    const { view } = this;
    if (view) view.dispatch(setDiagnostics(view.state, list.filter((p) => p.line !== undefined).map((p): Mark => ({ ...span(view.state.doc, p), severity: p.severity, message: p.hint ? `${p.message}\n${p.hint}` : p.message }))));
    this.redraw();
  }
  jump(p: Problem): void { const { view } = this; if (!view || p.line === undefined) return; const { from } = span(view.state.doc, p); view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'center' }) }); view.focus(); }

  /** Only a person's own key or click comes here. */
  async save(evenDuringRender = false): Promise<void> {
    this.stow();
    const x = this.now;
    if (!x || !x.writable || !this.dirty(x)) return;
    const text = x.state.doc.toString();
    try {
      if (!evenDuringRender && (await this.s.call<{ jobs: { state: string }[] }>('host.status', {})).jobs.some((j) => j.state === 'running')) { this.ask = 'render'; this.redraw(); return; }
      const r = await this.s.call<{ hash: string }>('source.write', { path: x.path, text: x.crlf ? text.replaceAll('\n', '\r\n') : text, base: x.base });
      x.disk = text; x.base = r.hash; this.ask = null; this.status = 'Saved.';
      void this.check();
    } catch (e) { if (e instanceof GenesisError && e.diagnostics[0].code === 'source.conflict') this.ask = 'conflict'; else this.status = said(e); }
    this.redraw();
  }
}
function span(doc: Text, p: Problem): { from: number; to: number } {
  const at = (line: number, column: number): number => { const l = doc.line(Math.min(doc.lines, Math.max(1, line))); return Math.min(l.to, l.from + Math.max(0, column - 1)); };
  const from = at(p.line!, p.column ?? 1), to = p.endLine !== undefined ? at(p.endLine, p.endColumn ?? 1) : doc.lineAt(from).to;
  return { from, to: Math.max(from, to) };
}

const desks = new WeakMap<Session, Desk>();
const GROUPS: readonly (readonly [string, string])[] = [['scenes/', 'Scenes'], ['packages/library/src/', 'Library'], ['packages/simulation/src/', 'Simulation'], ['packages/', 'Engine, read only']];
const groupOf = (path: string): string => GROUPS.find(([p]) => path.startsWith(p))![1], short = (path: string): string => path.replace(/^(scenes|packages\/(library|simulation)\/src|packages)\//, '').replace('/src/', '/');

export function Source({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), box = useRef<HTMLDivElement>(null), [, redraw] = useReducer((n: number) => n + 1, 0);
  let d = desks.get(s);
  if (!d) desks.set(s, (d = new Desk(s)));
  const desk = d;
  useEffect(() => desk.mount(box.current!, () => redraw(undefined as never)), [desk]);
  useEffect(() => { if (!s.sourceFor || !desk.files.length) return; const path = desk.fileOf(s.sourceFor); s.sourceFor = null; if (path) void desk.go(path); });
  const x = desk.now, dirty = x !== null && desk.dirty(x), node = s.document.nodes.find((n) => n.id === s.selected), own = desk.fileOf(s.selected);
  return <div class="source">
    <div class="plot-tools">
      <select aria-label="File" value={x?.path ?? ''} onChange={(e) => void desk.go(e.currentTarget.value)}>{GROUPS.map(([, name]) => <optgroup key={name} label={name}>{desk.files.filter((f) => groupOf(f.path) === name).map((f) => { const sheet = desk.sheets.get(f.path); return <option key={f.path} value={f.path}>{short(f.path)}{sheet && desk.dirty(sheet) ? ', edited' : ''}</option>; })}</optgroup>)}</select>
      {own && own !== x?.path && <button onClick={() => void desk.go(own)}>Source of {node?.label ?? node?.id ?? s.document.title}</button>}
      <button class="main" disabled={!dirty} title="Ctrl+S" onClick={() => void desk.save()}>Save</button><button disabled={!dirty} onClick={() => desk.revert()}>Revert</button>
      <label class="inline"><input type="checkbox" class="switch" checked={desk.live} onChange={(e) => desk.setLive(e.currentTarget.checked)} />Show shader drafts in the picture</label>
      <span class="gap" /><span class="hint" role="status">{desk.busy ? 'Checking' : desk.status}</span>
    </div>
    <div class={`source-body${desk.problems.length || desk.ask ? ' with-problems' : ''}`}>
      <div class="code" ref={box} />
      {(desk.problems.length > 0 || desk.ask) && <aside class="findings">
        {desk.ask === 'render' && <div class="ask"><p>A render is running from this window. Saving changes the code under it and stops it.</p><button onClick={() => void desk.save(true)}>Save and stop the render</button><button onClick={() => { desk.ask = null; redraw(undefined as never); }}>Not now</button></div>}
        {desk.ask === 'conflict' && <div class="ask"><p>This file changed on disk after you opened it.</p><button onClick={() => void desk.settle('theirs')}>Load it and drop my edits</button><button onClick={() => void desk.settle('mine')}>Save mine over it</button></div>}
        <ul>{desk.problems.map((p, i) => <li key={i} class={p.severity}><button onClick={() => desk.jump(p)}><b>{p.message}</b><small>{[p.line !== undefined ? `Line ${p.line}` : null, p.where, p.hint].filter(Boolean).join(', ')}</small></button></li>)}</ul>
      </aside>}
    </div>
  </div>;
}
