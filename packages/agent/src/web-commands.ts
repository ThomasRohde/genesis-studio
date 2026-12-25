import * as z from 'zod';

/** What a window sends for a page: its open scene, also when nothing on disk knows it, and a picture of the moment at which the page begins. */
export const webAsk = z.object({ scene: z.looseObject({ genesis: z.literal(1), name: z.string().max(200), title: z.string().max(400), nodes: z.array(z.looseObject({ generator: z.string(), params: z.record(z.string(), z.unknown()).optional() })) }), start: z.number().min(0), still: z.string() });

export const webCommands = {
  'web.save': {
    on: 'host', about: 'Saves a scene as one web page that draws it live in a browser with WebGPU, with its code, models and sound inside. The page needs no studio and no connection. It lands in out/web and goes nowhere by itself.',
    input: z.object({ scene: z.string().optional().describe('A scene of the project. Without it, the open one.'), time: z.number().min(0).default(0).describe('Seconds at which the page begins.') }),
  },
} as const;
/** The page, and what somebody who gets it can read in it. */
export interface WebPage { readonly page: string; readonly sound: boolean; readonly code: readonly string[]; readonly models: readonly { readonly title: string; readonly source: string }[] }
