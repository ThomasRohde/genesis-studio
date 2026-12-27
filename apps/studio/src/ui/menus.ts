import type { Direction } from './direction.ts';
import { history, noHistory } from './editing.ts';
import { bringing } from './bring-desk.ts';
import type { Ask } from './projects.tsx';
import type { Session } from './session.ts';
import { LAYOUTS, VIEW_NAMES, VIEWS, type LayoutName } from './views.ts';

/** What only the desktop app can do. The app gives the page this one function, see apps/desktop. */
export type Order = 'window.new' | 'folder.open' | 'download.show' | 'quit' | 'zoom.in' | 'zoom.out' | 'zoom.reset' | 'fullscreen' | 'devtools' | 'agents.claude' | 'agents.codex' | 'agents.json' | `agents.signin.${'claude' | 'codex' | 'antigravity'}` | 'updates.search' | 'licences.open' | 'about';
/** What became of a file that the page saved. `url` is the address that it was saved from. */
export interface Saved { readonly url: string; readonly name: string; readonly state: 'saved' | 'cancelled' | 'failed'; /** It is in the Downloads folder. */ readonly downloads: boolean }
export interface App {
  /** Nothing comes back. An order counts only right after a press of the person, so `do` belongs directly into the handler. */
  do(name: Order): void;
  /** Hears of every file from now on. */
  onSaved(hear: (x: Saved) => void): void;
}
declare global { interface Window { readonly genesisApp?: App } }

export interface Item {
  readonly name: string;
  readonly run: () => void;
  /** The keys that do the same without the menu, such as Ctrl+S. */
  readonly keys?: string | undefined;
  /** What it is about just now, in quiet letters. */
  readonly note?: string | undefined;
  readonly title?: string | undefined;
  readonly off?: boolean;
  /** Set for a choice: `one` of a group, or on and off alone. */
  readonly mark?: { readonly on: boolean; readonly one?: boolean };
  /** The menu stays open, to change several at once. */
  readonly stays?: boolean;
}
export interface Group { readonly title?: string; readonly items: readonly Item[] }
export interface Menu { readonly id: string; readonly name: string; /** Alt and this letter open it. */ readonly letter: string; readonly wide?: boolean; readonly groups: readonly Group[] }
export const PAGE_OF_PROJECT = 'https://github.com/ThomasRohde/genesis-studio';

export interface Around {
  readonly app: App | undefined;
  /** Undoes and repeats typing, when the person came from a text. */
  readonly production?: Direction;
  readonly text: { undo(): void; redo(): void } | null;
  readonly ask: (a: Ask) => void;
  readonly save: () => void;
  readonly start: () => void;
  readonly leave: (then: () => void) => void;
  readonly pickFile: () => void;
  readonly showKeys: () => void;
}

/** The one menu bar of the studio, the same in a browser and in the desktop app. A command stands here or as a button in the bar, never in both. */
export function menusOf(s: Session, { app, text, ask, save, start, leave, pickFile, showKeys, production }: Around): readonly Menu[] {
  const { entries, cursor } = s.engine.timeline, views = s.views, p = s.project;
  const film = production?.film;
  const only = (...items: readonly Item[]): readonly Item[] => (app ? items : []);
  const order = (name: string, o: Order, keys?: string): Item => ({ name, keys, run: () => app?.do(o) });
  const menus: readonly Menu[] = [
    { id: 'file', name: 'File', letter: 'f', groups: [
      { items: [
        { name: 'Start page', title: 'All scenes and projects with a picture, and how to work with an agent', run: start },
        { name: 'New scene', run: () => leave(() => { s.blank(); views.show('picture'); }) },
        ...(s.token ? [{ name: 'Films', title: 'Start a film from this scene or continue a production', run: () => { views.use('cut'); views.show('production'); } }] : []),
        { name: 'Projects', title: 'Open, copy or remove what you saved, with its earlier versions', run: () => ask({ what: 'projects' }) },
        ...(s.token ? [{ name: 'Bring in a project', title: 'A .genesis file. You can also drop it on the picture.', off: bringing(s).busy !== null, run: pickFile }] : []),
      ] },
      { items: [
        ...(production && film ? [
          { name: 'Save film as a file', title: 'Choose which takes and comments to include with the editable film', off: !!production.busy || production.pending || !!film.problems.length, run: () => production.pack(true) },
        ] : []),
        p ? { name: film ? 'Save scene' : 'Save', keys: text || (film && !production?.pending) ? undefined : 'Ctrl+S', off: !s.unsaved, run: save } : { name: film ? 'Save scene as a project' : 'Save as a project', keys: film || text ? undefined : 'Ctrl+S', run: save },
        ...(p ? [{ name: film ? 'Save a scene copy' : 'Save a copy', run: () => ask({ what: 'save-as' }) }] : []),
        { name: film ? 'Save scene as a file' : 'Save as a file', title: p ? 'To give the project to somebody. Its models and the code it needs go with it.' : 'Save the scene as a project first', off: !p, run: () => { if (p) void bringing(s).give(p.name, s.document.title); } },
        ...(s.token ? [{ name: 'Save as a web page', title: 'One file that shows the scene live in a browser, for somebody without the studio', off: bringing(s).busy !== null, run: () => void bringing(s).givePage() }] : []),
      ] },
      { items: only(order('New window', 'window.new'), order('Open my folder', 'folder.open'), order('Quit', 'quit')) },
    ] },
    { id: 'edit', name: 'Edit', letter: 'e', groups: [{ items: text
      ? [{ name: 'Undo', keys: 'Ctrl+Z', note: 'typing', run: () => text.undo() }, { name: 'Redo', keys: 'Ctrl+Y', note: 'typing', run: () => text.redo() }]
      : noHistory(views, !!film) ? ['Undo', 'Redo'].map((name) => ({ name, off: true, run: () => undefined }))
      : production && film ? (['undo', 'redo'] as const).map((op) => ({
          name: op === 'undo' ? 'Undo' : 'Redo', keys: op === 'undo' ? 'Ctrl+Z' : 'Ctrl+Y', note: film[op] ?? 'Film',
          off: !film[op] || production.pending || !!production.busy, run: () => history(production, op),
        }))
      : [{ name: 'Undo', keys: 'Ctrl+Z', note: cursor > 0 ? entries[cursor]?.label : undefined, off: cursor === 0, run: () => s.undo() }, { name: 'Redo', keys: 'Ctrl+Y', note: entries[cursor + 1]?.label, off: cursor >= entries.length - 1, run: () => s.redo() }] }] },
    { id: 'view', name: 'View', letter: 'v', wide: true, groups: [
      { title: 'Layouts', items: [
        ...(Object.keys(LAYOUTS) as LayoutName[]).map((l): Item => ({ name: LAYOUTS[l], mark: { on: views.layout === l, one: true }, run: () => views.use(l) })),
        { name: 'Reset this layout', run: () => views.reset() },
      ] },
      { title: 'Window', items: [
        ...only(order('Zoom in', 'zoom.in', 'Ctrl+Plus'), order('Zoom out', 'zoom.out', 'Ctrl+Minus'), order('Actual size', 'zoom.reset', 'Ctrl+0'), order('Full screen', 'fullscreen', 'F11')),
        { name: 'Reload', keys: 'Ctrl+R', title: 'Edits that are not saved stay', run: () => location.reload() },
      ] },
      { title: 'Views', items: VIEW_NAMES.map((v): Item => {
        const open = views.open.has(v), behind = open && !views.shown.has(v), closes = open && !behind;
        return { name: VIEWS[v], mark: { on: open }, note: behind ? 'behind another tab' : undefined, title: closes ? 'Close this view' : 'Bring this view to the front', stays: closes, run: () => { if (closes) views.close(v); else views.show(v); } };
      }) },
    ] },
    { id: 'agents', name: 'Agents', letter: 'a', groups: [
      { items: [{ name: 'Give an agent a task', run: () => views.show('agent') }, { name: 'What agents may do', run: () => views.show('app') }] },
      { items: only(order('Copy the command for Claude Code', 'agents.claude'), order('Copy the command for Codex', 'agents.codex'), order('Copy the settings as JSON', 'agents.json')) },
    ] },
    { id: 'help', name: 'Help', letter: 'h', groups: [
      { items: [...(s.token ? [{ name: 'Film guide', run: () => views.show('guide') }] : []), { name: 'Keys', run: showKeys }, { name: 'Page of the project', title: PAGE_OF_PROJECT, run: () => { window.open(PAGE_OF_PROJECT, '_blank', 'noopener'); } }, ...only(order('Search for updates', 'updates.search'), order('Licences', 'licences.open'))] },
      { items: only(order('Developer tools', 'devtools', 'Ctrl+Shift+I'), order('About', 'about')) },
    ] },
  ];
  return menus.map((m) => ({ ...m, groups: m.groups.filter((g) => g.items.length > 0) }));
}

/** The keys of the window that no menu shows, and those that open the menus. */
export const KEYS: readonly (readonly [keys: string, what: string])[] = [
  ['Space', 'Play or stop'], ['Left, Right', 'One frame back or on. With Shift, ten'], ['Home', 'Back to the start'],
  ['C', 'Comment on a place in the picture, for the agent'], ['F', 'Show only the picture, on the whole screen'], ['Escape', 'Back to the shots, or out of the whole screen'],
  ['W A S D, Q E', 'Move while you look around'], ['Ctrl+S', 'Save. In the code editor, save the file'],
  ['Ctrl+Z, Ctrl+Y', 'Undo and redo. In a text, only the typing'], ['F10', 'Go to the menus. The arrows move in them'], ['Alt+F, E, V, A, H', 'Open File, Edit, View, Agents or Help'],
];

/** The element that takes text, and with it Ctrl+Z. */
export const TEXT = 'input:not([type=range]):not([type=checkbox]), textarea, [contenteditable], [contenteditable] *, .monaco-editor *';
