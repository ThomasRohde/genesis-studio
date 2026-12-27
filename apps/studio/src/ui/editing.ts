import type { Views } from './views.ts';
import type { Direction } from './direction.ts';
import type { Cutting } from './cut.ts';

type Desk = Pick<Views, 'layout' | 'shown'> & Partial<Pick<Views, 'active'>>;

/** The visible editor decides whose playhead and whose history the person is using. */
export function editing({ layout, shown, active }: Desk) {
  if (active && shown.has(active)) {
    if (active === 'renders') return 'renders';
    if (layout === 'cut' && ['picture', 'scene', 'settings', 'history', 'film', 'curves', 'library', 'variations'].includes(active)) return 'picture';
    if (layout === 'sound' && (active === 'network' || active === 'score')) return 'score';
    if (active === 'mixer') return 'mix';
    if (active === 'monitor' || active === 'sequence') return shown.has('mixer') ? 'mix' : 'film';
  }
  if (shown.has('renders') && !shown.has('picture') && !shown.has('monitor')) return 'renders';
  if (layout === 'sound') return 'score';
  if (layout === 'cut') {
    if (shown.has('mixer') && (shown.has('monitor') || !shown.has('picture'))) return 'mix';
    if (shown.has('monitor') || (shown.has('sequence') && !shown.has('picture'))) return 'film';
    return 'picture';
  }
  return layout;
}

export function onFilm(views: Desk): boolean {
  const role = editing(views);
  return role === 'mix' || role === 'film';
}

export function noHistory(v: Desk, hasFilm: boolean): boolean {
  return editing(v) === 'renders' || (!hasFilm && onFilm(v));
}

/** The layout survives the trip through a camera or a score. Bringing back the cut never opens another scene. */
export function showFilm(d: Direction, mix = false): void {
  const { s, film } = d, v = s.views;
  s.set({ playing: false });
  if (v.layout !== 'cut') v.use('cut');
  // A saved layout can have one or three columns regardless of today's window size.
  // Show the background tabs first. The last choice in each group stays visible.
  if (!mix || !film) v.cover('mixer');
  if (!film) { v.show('monitor'); v.show('production'); return; }
  if (mix) {
    v.show('sequence');
    v.show('monitor');
    v.show('mixer');
    return;
  }
  v.show('production');
  v.show('monitor');
  v.show('sequence');
}

export function history(d: Direction, op: 'undo' | 'redo'): void {
  if (d.film?.[op] && !d.pending && !d.busy) void d.modify('production.history', { op });
}

export function filmKeys(c: Cutting, e: KeyboardEvent): void {
  if (e.defaultPrevented || !c.live || e.altKey || e.isComposing) return;
  const el = e.target as HTMLElement;
  if (el.closest('input:not([type=range]),select,textarea,dialog,[contenteditable],.monaco-editor,[role=menu]')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (el.matches('input[type=range]') && e.key !== ' ' && !mod) return;
  const step = e.shiftKey ? 10 : 1;
  if (mod && ['z', 'y'].includes(e.key.toLowerCase())) history(c.d, e.shiftKey || e.key.toLowerCase() === 'y' ? 'redo' : 'undo');
  else if (mod || !c.current) return;
  else if (e.key === 'ArrowLeft') c.seek(c.frame - step);
  else if (e.key === 'ArrowRight') c.seek(c.frame + step);
  else if (e.key === 'Home') c.seek(0);
  else if (e.key === 'End') c.seek(c.film.timing.total - 1);
  else if (e.key === ' ' && !el.closest('button,summary,a')) { if (!e.repeat) c.toggle(); }
  else if (e.key.toLowerCase() === 'c' && !e.repeat && !c.blocked) { c.pause(); c.d.review(c.frame, undefined, true); }
  else return;
  e.stopPropagation(); e.preventDefault();
}
