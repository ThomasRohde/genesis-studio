import { describe, expect, it } from 'vitest';
import { editing, onFilm } from '../src/ui/editing.ts';
import type { LayoutName, ViewName } from '../src/ui/views.ts';

const room = (layout: LayoutName, ...open: ViewName[]) => ({ layout, shown: new Set(open) });

describe('one visible editing clock', () => {
  it('distinguishes the sequence from an actual camera inside the film layout', () => {
    const preview = room('cut', 'production', 'monitor', 'agent', 'sequence');
    const source = room('cut', 'production', 'picture', 'settings', 'film');
    expect(editing(preview)).toBe('film');
    expect(onFilm(preview)).toBe(true);
    expect(editing(source)).toBe('picture');
    expect(onFilm(source)).toBe(false);
    expect(onFilm(room('cut', 'picture', 'sequence'))).toBe(false);
    expect(onFilm(room('picture', 'sequence', 'picture'))).toBe(false);
  });
  it('shares the film playhead with the mixer including on a narrow screen', () => {
    for (const desk of [room('cut', 'mixer', 'sequence'), room('cut', 'monitor', 'mixer', 'sequence')]) {
      expect(editing(desk)).toBe('mix');
      expect(onFilm(desk)).toBe(true);
    }
    expect(editing(room('sound', 'picture', 'score'))).toBe('score');
    expect(onFilm(room('sound', 'picture', 'score'))).toBe(false);
  });
  it('uses the editor that has focus when a person undocks a second one', () => {
    const wide = room('cut', 'monitor', 'picture', 'sequence', 'renders');
    expect(editing({ ...wide, active: 'renders' })).toBe('renders');
    expect(editing({ ...wide, active: 'picture' })).toBe('picture');
    expect(editing({ ...wide, active: 'sequence' })).toBe('film');
    expect(editing({ ...room('cut', 'picture', 'sequence'), active: 'monitor' })).toBe('picture');
  });
  it('follows a scene editor in front of a visible monitor', () => {
    for (const active of ['settings', 'film', 'scene', 'curves', 'history'] as const) {
      expect(editing({ ...room('cut', 'monitor', active), active })).toBe('picture');
    }
    expect(editing({ ...room('sound', 'network', 'renders'), active: 'network' })).toBe('score');
  });
  it('leaves a player, a maximised panel and an unrelated layout alone', () => {
    expect(editing(room('cut', 'renders', 'sequence', 'mixer'))).toBe('renders');
    expect(onFilm(room('cut', 'renders', 'sequence'))).toBe(false);
    expect(onFilm(room('cut', 'agent'))).toBe(false);
    expect(editing(room('code', 'picture', 'code'))).toBe('code');
    expect(editing(room('sketch', 'sketch-picture'))).toBe('sketch');
    expect(onFilm(room('cut', 'sequence'))).toBe(true);
  });
});
