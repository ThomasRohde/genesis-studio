import type { SceneDocument } from '@genesis/sdk';
import { same } from '@genesis/agent/work-changes';

/** Undo may produce a fresh object. Documents are immutable, so playback can reuse the comparison. */
export function savedState(): (current: SceneDocument, clean: SceneDocument | null) => boolean {
  let last: SceneDocument | null = null, saved: SceneDocument | null = null, equal = false;
  return (current, clean) => {
    if (last !== current || saved !== clean) {
      equal = clean !== null && same(current, clean);
      last = current; saved = clean;
    }
    return equal;
  };
}
/** Saving changes the base even when a newer edit is already in recovery. */
export function recoveryChanged(): (document: SceneDocument, unsaved: boolean, project: { name: string; hash: string } | null, clean: SceneDocument | null) => boolean {
  let last: SceneDocument | null = null, saved: SceneDocument | null = null, name: string | undefined, hash: string | undefined, dirty = false;
  return (document, unsaved, project, clean) => {
    if (last === document && saved === clean && dirty === unsaved && name === project?.name && hash === project?.hash) return false;
    last = document; saved = clean; dirty = unsaved; name = project?.name; hash = project?.hash;
    return true;
  };
}

export const draftKey = (name: string): string => `genesis.agent.words.${name}`;
export function carryDraft(from: string, to: string): void {
  if (from === to) return;
  const draft = sessionStorage.getItem(draftKey(from));
  if (draft && !sessionStorage.getItem(draftKey(to))) sessionStorage.setItem(draftKey(to), draft);
}
