/** Every panel of the window. The order is the order in the View menu. */
export const VIEWS = {
  picture: 'Picture', scene: 'Scene', library: 'Library', variations: 'Variations', history: 'History', settings: 'Settings',
  production: 'Production', mixer: 'Mixer', shots: 'Shots', sequence: 'Sequence', monitor: 'Film preview', film: 'Animation', curves: 'Curves', performance: 'Performance',
  files: 'Files', code: 'Code', problems: 'Problems', explain: 'Explain',
  sketch: 'TSL sketch', 'sketch-picture': 'Sketch picture', 'sketch-wgsl': 'Sketch as WGSL',
  renders: 'Renders',
  agent: 'Agent', network: 'Network', score: 'Score',
  app: 'App settings', guide: 'Film guide',
} as const;
export type ViewName = keyof typeof VIEWS;
export const VIEW_NAMES = Object.keys(VIEWS) as readonly ViewName[];
export const LAYOUTS = { picture: 'Picture', cut: 'Film', code: 'Code', sketch: 'TSL sketch', sound: 'Sound' } as const;
export type LayoutName = keyof typeof LAYOUTS;

/** What the workspace does for the rest of the studio. */
export interface Dock { /** For an agent: opens a view and takes neither the keyboard nor a view that the person made large. */ bring?(v: ViewName): boolean; cover?(v: ViewName): void; show(v: ViewName): void; close(v: ViewName): void; use(l: LayoutName): void; reset(): void; count(v: ViewName, n: number): void }

/** Which panels are there. The session reads it, and the workspace keeps it up to date. */
export class Views {
  /** In the layout, perhaps behind another tab. */
  open: ReadonlySet<ViewName> = new Set();
  /** On the screen. */
  shown: ReadonlySet<ViewName> = new Set();
  active: ViewName | undefined;
  layout: LayoutName = 'picture';
  private dock: Dock | null = null;
  private pending: LayoutName | null = null;
  private waiting: ((dock: Dock) => void)[] = [];
  private readonly changed: () => void;

  constructor(changed: () => void) { this.changed = changed; }
  /** Brings a view to the front, and opens it when it is closed. Before the workspace is there, it waits. */
  show(v: ViewName): void { if (this.dock) this.dock.show(v); else this.waiting.push((d) => d.show(v)); }
  /** Let a sibling take its place, including when restoring a saved layout. */
  cover(v: ViewName): void { if (this.dock) this.dock.cover?.(v); else this.waiting.push((d) => d.cover?.(v)); }
  /** Opens a view without disturbing the person. `large` means that they made one view fill the window. */
  bring(v: ViewName): 'shown' | 'large' | 'closed' { return !this.dock?.bring ? 'closed' : this.dock.bring(v) ? 'shown' : 'large'; }
  close(v: ViewName): void { this.dock?.close(v); }
  use(l: LayoutName): void { if (this.dock) this.dock.use(l); else this.pending = l; }
  reset(): void { this.dock?.reset(); }
  /** Shows a number behind the name of a view. */
  count(v: ViewName, n: number): void { this.dock?.count(v, n); }

  attach(dock: Dock): () => void {
    this.dock = dock;
    if (this.pending) dock.use(this.pending);
    this.pending = null;
    for (const act of this.waiting) act(dock);
    this.waiting = [];
    return () => { this.dock = null; };
  }
  report(layout: LayoutName, open: ReadonlySet<ViewName>, shown: ReadonlySet<ViewName>, active?: ViewName): void {
    const same = (a: ReadonlySet<ViewName>, b: ReadonlySet<ViewName>): boolean => a.size === b.size && [...a].every((x) => b.has(x));
    if (active === this.active && layout === this.layout && same(open, this.open) && same(shown, this.shown)) return;
    this.active = active; this.layout = layout; this.open = open; this.shown = shown;
    this.changed();
  }
}
