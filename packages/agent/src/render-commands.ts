import * as z from 'zod';

/**
 * Commands of the Renders view. Everybody may read the list, so an agent can see what another one renders before it starts
 * a film of its own. Files open only in a studio window.
 */
const path = z.string().max(500).describe('Path inside the project, as renders.list gives it.');
const id = z.string().regex(/^[a-z0-9-]{4,40}$/);

export const renderCommands = {
  'renders.list': {
    on: 'host', about: 'Renders that run now, films that stopped halfway, and finished pictures and films, newest first. It covers every render host of the project, also those in copies under out/, and says who started each one.',
    input: z.object({
      kind: z.enum(['all', 'film', 'still', 'sheet']).default('all'), text: z.string().max(200).default('').describe('Only paths and scenes that contain all of these words.'),
      limit: z.number().int().min(0).max(600).default(60).describe('Finished renders to return. 0 asks only about running and stopped ones, which is much faster.'),
    }),
  },
  'renders.open': { on: 'host', by: 'person', about: 'Size, length and origin of one render, and an address that plays it in this window.', input: z.object({ path }) },
  'renders.play': { on: 'host', by: 'person', about: 'Makes a copy of a film that the browser can play, and keeps it. Answers within two seconds with the part that is done, and with an address when it is ready.', input: z.object({ path }) },
  'renders.reveal': { on: 'host', by: 'person', about: 'Shows the file in the file manager.', input: z.object({ path }) },
  'renders.stop': { on: 'host', by: 'person', about: 'Stops a running film of any host of the project. Its finished frames are kept.', input: z.object({ id }) },
  'renders.continue': { on: 'host', by: 'person', about: 'Continues a film that stopped, exactly as it was planned, even when the scene has changed since.', input: z.object({ id }) },
  'renders.dismiss': { on: 'host', by: 'person', about: 'Takes a stopped render off the list. Its files stay.', input: z.object({ id }) },
} as const;
