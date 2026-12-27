import { describe, expect, it, vi } from 'vitest';
import { KEYS, menusOf, type Around, type Item, type Menu, type Order } from '../src/ui/menus.ts';
import type { Session } from '../src/ui/session.ts';
import { VIEW_NAMES, VIEWS } from '../src/ui/views.ts';

const step = (label: string) => ({ label });
function session(over: object = {}): Session {
  return { token: 't', unsaved: true, project: null, document: { title: 'Untitled' }, engine: { timeline: { entries: [step('Open'), step('Key'), step('Fog')], cursor: 1 } }, undo: vi.fn(), redo: vi.fn(), blank: vi.fn(), onHost: () => undefined, subscribe: () => () => undefined,
    views: { layout: 'picture', open: new Set(['picture', 'renders']), shown: new Set(['picture']), show: vi.fn(), close: vi.fn(), use: vi.fn(), reset: vi.fn() }, ...over } as unknown as Session;
}
const around = (over: Partial<Around> = {}): Around => ({ app: undefined, text: null, ask: vi.fn(), save: vi.fn(), start: vi.fn(), leave: (then) => then(), pickFile: vi.fn(), showKeys: vi.fn(), ...over });
const items = (m: readonly Menu[]): Item[] => m.flatMap((x) => x.groups.flatMap((g) => [...g.items]));
const item = (m: readonly Menu[], menu: string, name: string): Item => items(m.filter((x) => x.name === menu)).find((i) => i.name === name)!;

describe('the menus', () => {
  it('have no command twice, and a letter of their own', () => {
    for (const app of [undefined, { do: vi.fn(), onSaved: vi.fn() }]) for (const s of [session(), session({ project: { name: 'a' } })]) {
      const menus = menusOf(s, around({ app })), names = items(menus).filter((i) => !i.mark).map((i) => i.name);
      expect(new Set(names).size).toBe(names.length);
      expect(new Set(menus.map((m) => m.letter)).size).toBe(menus.length);
      expect(menus.every((m) => m.groups.length > 0 && m.groups.every((g) => g.items.length > 0))).toBe(true);
    }
  });
  it('offers no hidden scene undo in Renders or before a film is open', () => {
    for (const panel of ['renders', 'monitor']) {
      const s = session({ views: { layout: 'cut', active: panel, open: new Set([panel]), shown: new Set([panel]) } });
      for (const name of ['Undo', 'Redo']) {
        const action = item(menusOf(s, around()), 'Edit', name);
        expect(action.off).toBe(true);
        expect(action.keys).toBeUndefined();
      }
    }
  });
  it('show what only the app can do in the app alone, and ask it at once', () => {
    const done: Order[] = [], here = menusOf(session(), around()), there = menusOf(session(), around({ app: { do: (o) => done.push(o), onSaved: () => undefined } }));
    const known = new Set(items(here).map((i) => i.name)), more = items(there).filter((i) => !known.has(i.name));
    for (const i of more) i.run();
    expect(done.sort()).toEqual(['about', 'agents.claude', 'agents.codex', 'agents.json', 'devtools', 'folder.open', 'fullscreen', 'licences.open', 'quit', 'updates.search', 'window.new', 'zoom.in', 'zoom.out', 'zoom.reset']);
  });
  it('name every view and close only the one in sight', () => {
    const s = session(), m = menusOf(s, around());
    expect(m.find((x) => x.name === 'View')!.groups.at(-1)!.items.map((i) => i.name)).toEqual(VIEW_NAMES.map((v) => VIEWS[v]));
    const views = m.find((x) => x.name === 'View')!.groups.at(-1)!.items, of = (n: string): Item => views.find((i) => i.name === n)!;
    of('Picture').run(); expect(s.views.close).toHaveBeenCalledWith('picture');
    expect(of('Renders').note).toBe('behind another tab'); of('Renders').run(); expect(s.views.show).toHaveBeenCalledWith('renders');
  });
  it('undo the scene, or the typing when the person came from a text', () => {
    const s = session(), text = { undo: vi.fn(), redo: vi.fn() };
    expect(item(menusOf(s, around()), 'Edit', 'Undo').note).toBe('Key'); expect(item(menusOf(s, around()), 'Edit', 'Redo').note).toBe('Fog');
    item(menusOf(s, around({ text })), 'Edit', 'Undo').run(); expect(text.undo).toHaveBeenCalled(); expect(s.undo).not.toHaveBeenCalled();
    const first = menusOf(session({ engine: { timeline: { entries: [step('Open')], cursor: 0 } } }), around());
    expect([item(first, 'Edit', 'Undo').off, item(first, 'Edit', 'Redo').off]).toEqual([true, true]);
  });
  it('save a project in place, and ask for a name before that', () => {
    expect(item(menusOf(session(), around()), 'File', 'Save as a project').off).toBeFalsy();
    expect(item(menusOf(session(), around()), 'File', 'Save as a file').off).toBe(true);
    // A page is made from what is on the screen, so nothing has to be saved first. Without a host there is nobody to make it.
    expect(item(menusOf(session(), around()), 'File', 'Save as a web page').off).toBe(false);
    expect(item(menusOf(session({ token: '' }), around()), 'File', 'Save as a web page')).toBeUndefined();
    const saved = menusOf(session({ project: { name: 'a' }, unsaved: false }), around());
    expect([item(saved, 'File', 'Save').off, item(saved, 'File', 'Save as a file').off]).toEqual([true, false]);
  });
  it('are named in the list of keys', () => { expect(KEYS.some(([k]) => k === `Alt+${menusOf(session(), around()).map((m) => m.letter.toUpperCase()).join(', ')}`)).toBe(true); });
});
