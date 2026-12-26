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
