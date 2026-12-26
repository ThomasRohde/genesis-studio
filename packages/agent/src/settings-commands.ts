import * as z from 'zod';

/** What agents may do through the studio. Each one is a switch in App settings, and all of them are on at first. */
export const PERMISSIONS = {
  look: 'See what the window shows', review: 'Send up to 10 seconds of sound and 12 film frames per review to the agent', picture: 'Take the picture in the window', show: 'Open views', measure: 'Measure the speed',
  change: 'Change scenes and sound', code: 'Write code', film: 'Render films',
  bring: 'Import audio from the project folder', record: 'Generate recordings with a sound model',
} as const;
export type Permission = keyof typeof PERMISSIONS;
export type Permissions = Readonly<Record<Permission, boolean>>;
export interface SettingsView { readonly agents: Permissions; /** The desktop app searches for a newer version once a day. A studio without the app does not read it. */ readonly updates: boolean; /** The person decides about each recording before it is generated. Off at first. */ readonly ask: boolean; /** Set while the file with the settings cannot be used, in words for the person. */ readonly problem: string | null }

const on = z.boolean().optional();
export const settingsCommands = {
  'settings.get': { on: 'host', about: 'What the person allows agents to do through the studio. What is off is refused, so look here before you plan around it.', input: z.object({}) },
  'settings.pending': { on: 'host', by: 'person', about: 'Requests waiting for this window.', input: z.object({}) },
  'settings.answer': { on: 'host', by: 'person', about: 'Decide on this one command without changing settings.', input: z.object({ id: z.string(), allow: z.boolean() }).strict() },
  'settings.set': { on: 'host', by: 'person', about: 'Allows agents something or takes it away, and says whether the app searches for updates and whether it asks before each generated recording.', input: z.object({ agents: z.object({ look: on, picture: on, review: on, show: on, measure: on, change: on, code: on, film: on, bring: on, record: on }).strict().optional(), updates: on, ask: on }).strict() },
} as const;
