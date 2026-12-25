import { GenesisError, type Diagnostic } from '@genesis/sdk';
import { notInPreview } from '@genesis/render';
import type { WindowNews, WindowReport } from '@genesis/agent';
import type { Session } from './session.ts';
import { VIEW_NAMES, VIEWS, type ViewName } from './views.ts';

const KEEPS = 60, TELLS = 8;
/** What the window said, in order, and how far each agent has read. */
export class WindowLog {
  private lines: { readonly n: number; readonly text: string }[] = [];
  private n = 0;
  private readonly read = new Map<string, { n: number; problems: string }>();
  say(text: string): void { this.lines.push({ n: ++this.n, text }); if (this.lines.length > KEEPS) this.lines.shift(); }
  /** An agent hears only what is said after it came. Problems that are there already count as known, because `studio.look` lists them. */
  meet(agent: string, problems: readonly Diagnostic[]): void { if (!this.read.has(agent)) this.read.set(agent, { n: this.n, problems: JSON.stringify(problems) }); }
  since(agent: string, problems: readonly Diagnostic[]): WindowNews {
    const at = this.read.get(agent) ?? { n: 0, problems: '[]' }, now = JSON.stringify(problems);
    this.read.set(agent, { n: this.n, problems: now });
    return { said: this.lines.filter((l) => l.n > at.n).slice(-TELLS).map((l) => l.text), problems: now === at.problems ? [] : problems.map(brief) };
  }
}
const brief = (d: Diagnostic): WindowReport['problems'][number] => ({ severity: d.severity, code: d.code, message: d.message, ...(d.path ? { path: d.path } : {}), ...(d.hint ? { hint: d.hint } : {}), ...(d.details ? { details: d.details } : {}) });

/** Notices when a change makes a playing scene slower. The rate needs a moment to settle after each change. */
const SETTLE_MS = 2500, STEADY_MS = 1000;
export class RateWatch {
  private since: number | null = null;
  private before: { readonly rate: number; readonly share: number; readonly at: number } | null = null;
  private seen: unknown = null;
  private last = { rate: 0, share: 1 };
  /** `of` is the scene as it stands. Another one means that something changed. Returns a sentence once, or null. */
  tick(now: number, of: unknown, playing: boolean, rate: number, share: number, wanted: number): string | null {
    // The numbers of this moment may belong to the change already.
    const changed = this.seen !== null && of !== this.seen, { last } = this;
    this.seen = of; this.last = { rate, share };
    if (!playing) { this.since = null; this.before = null; return null; }
    this.since ??= now;
    if (changed) {
      if (!this.before && now - this.since > STEADY_MS && last.rate > 1) this.before = { ...last, at: now }; else if (this.before) this.before = { ...this.before, at: now }; // many small changes, as in a drag, count as one
      return null;
    }
    const b = this.before;
    if (!b || now - b.at < SETTLE_MS) return null;
    this.before = null;
    if (rate < b.rate * 0.8 && rate < wanted * 0.9) return `The preview became slower with the last change: from ${b.rate.toFixed(0)} to ${rate.toFixed(0)} pictures per second. The scene is made for ${wanted}.`;
    return share < b.share - 0.01 ? `The last change made the scene heavier. The studio lowered the resolution from ${Math.round(b.share * 100)}% to ${Math.round(share * 100)}% to keep up.` : null;
  }
}

/** Everything an agent may know about the window, taken from what the person sees. */
export function reportOf(s: Session): WindowReport {
  const { views, document: d, readout: r } = s, node = d.nodes.find((n) => n.id === s.selected), size = s.pictureSize, without = s.look === 'picture' && !s.reading && r.samples === 0 && s.cooked ? notInPreview(s.cooked.scene) : '';
  return {
    scene: d.name, title: d.title, unsaved: s.unsaved, layout: views.layout, views: { inFront: [...views.shown], behind: [...views.open].filter((v) => !views.shown.has(v)) },
    time: +s.snapped.toFixed(4), shot: s.activeShot?.id ?? null, playing: s.playing, presenting: s.presenting,
    selected: node ? { node: node.id, label: node.label ?? node.id } : null, camera: s.free ? 'free' : 'shot',
    picture: size ? { look: s.look, kind: s.reading ? 'value' : r.samples > 0 ? 'traced' : 'preview', samples: r.samples, width: size.width, height: size.height, share: s.playing ? s.share : 1, ...(without ? { leavesOut: without } : {}), ...(s.drafted ? { draft: true as const } : {}), ...(s.comparing ? { before: true as const } : {}) } : null,
    speed: { rate: s.playing ? +r.fps.toFixed(1) : null, wanted: d.fps, msPerPicture: +r.ms.toFixed(1) },
    problems: s.problems.slice(0, 20).map(brief), message: s.notice?.text ?? null, unsavedFiles: s.unsavedFiles,
  };
}

const TYPES = 'input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable], [contenteditable] *, .monaco-editor *, dialog *';
/** Opens a view for an agent. The person comes first: nothing opens while they type, drag or present, and nothing of theirs closes. */
export function bringView(s: Session, name: string): { view: string; shown: boolean; note?: string } {
  if (!Object.hasOwn(VIEWS, name)) throw new GenesisError({ severity: 'error', code: 'view.unknown', message: `there is no view "${name}"`, hint: `views: ${VIEW_NAMES.join(', ')}` });
  const v = name as ViewName, no = (note: string): { view: string; shown: boolean; note: string } => ({ view: v, shown: false, note });
  if (s.views.shown.has(v)) return { view: v, shown: true, note: 'it was in front already' };
  if (s.presenting) return no('the person presents the picture, so nothing opened');
  if (s.busyHand || document.activeElement?.matches(TYPES)) return no('the person is typing or dragging, so nothing opened. Say with work.say what you want to show, or try again later');
  const done = s.views.bring(v);
  if (done !== 'shown') return no(done === 'large' ? 'the person made one view large, so nothing opened' : 'the start page is open, so there are no views yet');
  // A question to the person must not vanish behind this.
  if (!s.notice?.action) s.tell({ text: `The agent opened ${VIEWS[v]}.`, brief: true });
  return { view: v, shown: true };
}
