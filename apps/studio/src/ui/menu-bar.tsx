import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { bringing } from './bring-desk.ts';
import { PROJECT_ENDING } from './bring-text.ts';
import { KEYS, menusOf, TEXT, type Around, type Item, type Menu } from './menus.ts';
import { Dialog, useSession } from './parts.tsx';
import type { Session } from './session.ts';

/** The code editor keeps its own steps, and a field leaves them to the browser. */
function typing(from: HTMLElement | null): Around['text'] {
  if (!from?.isConnected || !from.matches(TEXT)) return null;
  const go = (what: 'undo' | 'redo') => (): void => {
    if (!from.closest('.monaco-editor')) { document.execCommand(what); return; }
    void import('../code/monaco.ts').then(({ monaco }) => monaco.editor.getEditors().find((e) => e.getDomNode()?.contains(from))?.trigger('menu', what, null));
  };
  return { undo: go('undo'), redo: go('redo') };
}

type Props = { session: Session } & Omit<Around, 'app' | 'text' | 'pickFile' | 'showKeys'>;

/**
 * The menus of the studio. The mouse, the arrows, the first letter of a command, Alt with the letter of a menu, and F10 all work.
 * The keyboard goes back to where it was, so a person who writes code can use a menu and write on.
 */
export function MenuBar({ session, ...does }: Props): JSX.Element {
  const s = useSession(session), nav = useRef<HTMLElement>(null), pick = useRef<HTMLInputElement>(null), back = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState<string | null>(null), [at, setAt] = useState('file'), [keys, setKeys] = useState(false), [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => bringing(s).subscribe(() => tick(undefined as never)), [s]);
  const menus = menusOf(s, { ...does, app: window.genesisApp, text: typing(back.current), pickFile: () => pick.current!.click(), showKeys: () => setKeys(true) });

  const top = (id: string): HTMLButtonElement => nav.current!.querySelector<HTMLButtonElement>(`#menu-of-${id}`)!, sheet = (id: string): HTMLElement => document.getElementById(`menu-${id}`)!;
  /** Remembers where the keyboard was, unless it is in the menus already. */
  const remember = (): void => { const a = document.activeElement as HTMLElement | null; if (!a || !nav.current!.contains(a)) back.current = a === document.body ? null : a; };
  const enter = (id: string): void => { if (!sheet(id).contains(document.activeElement)) sheet(id).querySelector<HTMLElement>('button:not(:disabled)')?.focus(); };
  const show = (id: string): void => { remember(); setAt(id); if (!sheet(id).matches(':popover-open')) sheet(id).showPopover(); enter(id); };
  const close = (): void => { for (const m of menus) if (sheet(m.id).matches(':popover-open')) sheet(m.id).hidePopover(); };
  const home = (): void => { close(); const b = back.current; if (b?.isConnected) b.focus(); else (document.activeElement as HTMLElement | null)?.blur(); };
  const beside = (id: string, by: number): Menu => menus[(menus.findIndex((m) => m.id === id) + by + menus.length) % menus.length]!;
  const choose = (i: Item): void => { if (!i.stays) home(); i.run(); };

  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || s.presenting || document.querySelector(':modal')) return;
      const m = e.altKey ? menus.find((x) => x.letter === e.key.toLowerCase()) : undefined;
      if (m) show(m.id); else if (e.key === 'F10' && !e.altKey) { if (nav.current!.contains(document.activeElement)) home(); else { remember(); top(at).focus(); } } else return;
      e.preventDefault(); e.stopPropagation();
    };
    // Before the code editor hears it.
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  });

  /** The keys of the studio, such as Space for play, rest while the keyboard is in a menu. Those with Ctrl go on. */
  const own = (e: KeyboardEvent, moves: Readonly<Record<string, () => void>>): void => {
    if (e.ctrlKey || e.metaKey) { home(); return; }
    if (e.altKey) return;
    e.stopPropagation();
    const go = moves[e.key];
    if (go) { e.preventDefault(); go(); }
  };
  const onTop = (m: Menu) => (e: KeyboardEvent): void => {
    const to = (by: number) => (): void => { const n = beside(m.id, by); setAt(n.id); top(n.id).focus(); }, down = (): void => show(m.id);
    own(e, { ArrowLeft: to(-1), ArrowRight: to(1), ArrowDown: down, ArrowUp: down, Enter: down, ' ': down, Escape: home });
  };
  const inside = (m: Menu) => (e: KeyboardEvent): void => {
    const all = [...sheet(m.id).querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], now = all.indexOf(document.activeElement as HTMLButtonElement), to = (n: number) => (): void => all[(n + all.length) % all.length]?.focus();
    own(e, { ArrowDown: to(now + 1), ArrowUp: to(now < 0 ? -1 : now - 1), Home: to(0), End: to(-1), ArrowLeft: () => show(beside(m.id, -1).id), ArrowRight: () => show(beside(m.id, 1).id), Escape: home, Tab: home });
    if (/^\p{L}$/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) [...all.slice(now + 1), ...all.slice(0, now + 1)].find((b) => b.textContent!.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
  };

  return <nav class="menus" role="menubar" aria-label="Menus" ref={nav}>
    {menus.map((m) => <span key={m.id} role="none">
      <button id={`menu-of-${m.id}`} role="menuitem" popovertarget={`menu-${m.id}`} aria-haspopup="menu" aria-expanded={open === m.id} aria-keyshortcuts={`Alt+${m.letter.toUpperCase()}`} tabIndex={m.id === at ? 0 : -1}
        onMouseDown={(e) => e.preventDefault()} onClick={() => { remember(); setAt(m.id); }} onPointerEnter={() => { if (open && open !== m.id) show(m.id); }} onKeyDown={onTop(m)}>{m.name}</button>
      <div id={`menu-${m.id}`} class={m.wide ? 'menu wide' : 'menu'} popover="auto" role="menu" aria-label={m.name} onKeyDown={inside(m)}
        onToggle={(e) => { if ((e as ToggleEvent).newState === 'open') { setOpen(m.id); enter(m.id); } else setOpen((o) => (o === m.id ? null : o)); }}>
        {m.groups.map((g, n) => <div key={n} role="group" {...(g.title ? { 'aria-label': g.title } : {})}>
          {g.title && <p>{g.title}</p>}
          {g.items.map((i) => <button key={i.name} role={i.mark ? (i.mark.one ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'} {...(i.mark ? { 'aria-checked': i.mark.on } : {})} tabIndex={-1} disabled={i.off ?? false} title={i.title} aria-keyshortcuts={i.keys?.replace('Ctrl', 'Control')} onClick={() => choose(i)}>
            <span>{i.name}</span>{i.note && <small>{i.note}</small>}{i.keys && <kbd aria-hidden="true">{i.keys}</kbd>}</button>)}
        </div>)}
      </div>
    </span>)}
    <input ref={pick} type="file" hidden accept={PROJECT_ENDING} aria-label="File of a project" onChange={(e) => { const files = [...e.currentTarget.files!]; e.currentTarget.value = ''; if (files.length) void bringing(s).bringIn(files); }} />
    {keys && <Dialog title="Keys" onClose={() => setKeys(false)}><dl class="keys">{KEYS.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl></Dialog>}
  </nav>;
}
