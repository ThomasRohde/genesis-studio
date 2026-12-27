import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { ProductionInfo } from '@genesis/agent/production';

export const filmTime = ({ fps, frames, shots }: Pick<ProductionInfo, 'fps' | 'frames' | 'shots'>): string =>
  fps && frames && shots ? `${shots} ${shots === 1 ? 'shot' : 'shots'} · ${+(frames / fps).toFixed(2)} s` : 'No shots yet';

export function FirstCut({ checked, set }: { checked: boolean; set: (on: boolean) => void }): JSX.Element {
  return <label class="first-cut"><input type="checkbox" checked={checked} onChange={(e) => set(e.currentTarget.checked)} />
    <span>Start with all camera shots<small>{checked ? 'Edit the order and timing in Sequence.' : 'Choose the shots yourself after opening.'}</small></span></label>;
}

export interface Opening { title: string; brief: string; firstCut: boolean }
export interface Choice { id: string; title: string }
export function StartFilm({ picked, scenes, projects, select, busy, make }: {
  picked: Choice; scenes: Choice[]; projects: readonly Choice[]; select: (id: string) => void;
  busy: boolean; make: (data: Opening, guide: boolean) => void;
}): JSX.Element {
  const [title, name] = useState(''), [brief, say] = useState(''), [firstCut, set] = useState(true), [guide, show] = useState(false);
  const option = (c: Choice) => <option value={c.id} key={c.id}>{c.title}</option>;
  return <form class="new-film" onSubmit={(e) => {
    e.preventDefault();
    if (!busy) make({ title: title.trim() || picked.title.slice(0, 160), brief, firstCut }, guide);
  }}>
    <h1>Make a film</h1>
    <p>Begin with a copy of a scene and its sound. The original stays as it is.</p>
    <div class="film-entry">
      <label>Film title<input type="text" maxLength={160} value={title} placeholder={picked.title} onInput={(e) => name(e.currentTarget.value)} /></label>
      <label>Opening scene<select aria-label="Opening scene" value={picked.id} onChange={(e) => select(e.currentTarget.value)}>
        <optgroup label="Open picture">{option(scenes[0])}</optgroup>
        {projects.length > 0 && <optgroup label="Your projects">{projects.map(option)}</optgroup>}
        {scenes.length > 1 && <optgroup label="Scene library">{scenes.slice(1).map(option)}</optgroup>}
      </select></label>
    </div>
    <FirstCut checked={firstCut} set={set} />
    <details><summary>Creative direction</summary>
      <textarea class="text" rows={3} maxLength={8000} aria-label="Creative direction" value={brief} placeholder="What should change as the film unfolds?" onInput={(e) => say(e.currentTarget.value)} />
    </details>
    <div class="film-begin">
      <button class="main" type="submit" disabled={busy}>{busy ? 'Opening…' : 'Create film'}</button>
      <label class="first-cut"><input type="checkbox" checked={guide} onChange={(e) => show(e.currentTarget.checked)} />Show film guide</label>
    </div>
  </form>;
}
