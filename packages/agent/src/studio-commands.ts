import * as z from 'zod';
import { editSchema } from './edit-schema.ts';

/** An agent looks into the studio window of the person. It never closes, moves or resizes anything there. */
export const studioCommands = {
  'studio.look': {
    on: 'host', about: 'What the studio window shows now: the scene, time, shot and selection, the views in front and behind, how the picture is drawn and what it leaves out, the speed, and the problems and messages the person sees. With picture you also get the picture in the window, from the camera of the person.',
    input: z.object({ picture: z.boolean().default(false).describe('Also the picture as it stands in the window. The person sees that you took it. render.frame makes one of your own.'), window: z.string().max(40).optional().describe('Id from host.status. Without it, the window you work in, or the one in front.') }),
  },
  'studio.show': {
    on: 'host', about: 'Opens a view of the studio window or brings it to the front, so that the person sees what you talk about. It waits for nobody: while the person types or presents, nothing opens and the answer says so. You cannot close or move views.',
    input: z.object({ view: z.string().max(40).describe('Name of a view, such as performance, curves, code or renders. A wrong name brings the list.') }),
  },
  'studio.measure': {
    on: 'host', about: 'Plays a part of a scene for some seconds beside the window and measures it: time per frame, rate, the dearest passes on the graphics card, slow nodes, slow parts of the film and memory. The answer says which part it `played`, so begin elsewhere with `time` or play longer to see more. With edits it plays the scene with and without them in turns and says which is faster, so use it before you call something faster. Refused while a film renders.',
    input: z.object({
      scene: z.string().optional().describe('Without it, the open scene.'), edits: z.array(editSchema).min(1).optional().describe('Edits to compare with the scene as it is. Nothing is changed.'),
      shot: z.string().optional(), time: z.number().min(0).optional().describe('Where to begin. Without it, the start of the shot. A simulation first runs up to there.'),
      width: z.number().int().min(64).max(3840).default(1280), height: z.number().int().min(64).max(2160).default(720), seconds: z.number().min(1).max(20).default(4).describe('How long to play each version.'),
    }),
  },
} as const;

export interface WindowReport {
  readonly scene: string; readonly title: string; readonly unsaved: boolean;
  readonly layout: string; readonly views: { readonly inFront: readonly string[]; readonly behind: readonly string[] };
  readonly time: number; readonly shot: string | null; readonly playing: boolean; readonly presenting: boolean;
  readonly selected: { readonly node: string; readonly label: string } | null;
  /** `free` while the person looks around on their own. */
  readonly camera: 'shot' | 'free';
  /** Null while the picture is closed or behind another tab. */
  readonly picture: { readonly look: string; readonly kind: 'preview' | 'traced' | 'value'; readonly samples: number; readonly width: number; readonly height: number; /** Part of the full resolution, which falls while a heavy scene plays. */ readonly share: number; readonly leavesOut?: string; readonly draft?: true; readonly before?: true } | null;
  readonly speed: { /** Pictures per second, while the scene plays. */ readonly rate: number | null; readonly wanted: number; readonly msPerPicture: number };
  readonly problems: readonly { readonly severity: string; readonly code: string; readonly message: string; readonly path?: string; readonly hint?: string; readonly details?: string }[];
  readonly message: string | null;
  /** Files in the editor with changes that are not saved. Never their text. */
  readonly unsavedFiles: number;
}
/** What the window said since the agent heard from it last. */
export interface WindowNews { readonly said: readonly string[]; readonly problems: WindowReport['problems'] }
export interface Speed {
  readonly msPerFrame: number; readonly slowest5Percent: number; readonly rate: number; readonly frames: number;
  readonly build: number; readonly simulate: number; readonly gpu: number | null; readonly passes: readonly { readonly name: string; readonly ms: number }[]; readonly slowNodes: readonly { readonly node: string; readonly ms: number }[];
  /** A part of the film that takes much longer than the rest, in seconds of the film. */
  readonly slowPart?: { readonly from: number; readonly to: number; readonly msPerFrame: number };
}
export interface Measured {
  readonly shot: string; /** Seconds of the film that were played. */ readonly played: { readonly from: number; readonly to: number }; readonly drawn: 'preview' | 'traced'; readonly width: number; readonly height: number; readonly wanted: number; readonly now: Speed; readonly withEdits?: Speed;
  readonly verdict: string; readonly traceMemory: number; readonly notes: readonly string[];
}
