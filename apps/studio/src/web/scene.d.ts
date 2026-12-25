/** What the host puts into the page of one scene, see packages/agent/src/web.ts. */
declare module 'virtual:genesis/scene' {
  import type { SceneDocument } from '@genesis/sdk';
  import type { Soundtrack } from '@genesis/sound';
  export const scene: SceneDocument;
  export const start: number;
  /** Imported models by id, their files as base64. */
  export const models: Readonly<Record<string, string>>;
  export const track: Soundtrack | null;
}
