import * as z from 'zod';

/** The programs that the studio can start. There is no way to name another one. */
export const PROGRAMS = ['claude', 'codex', 'antigravity'] as const;
export type ProgramId = (typeof PROGRAMS)[number];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];
/** The name of a model stands on the command line of the program, so it can never look like an option. */
const model = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/i);

/**
 * The start button. All of it is for a person at a studio window. The task does not pass through here: `work.ask` keeps it,
 * and the agent fetches it through the MCP server, so no text from the page ever reaches a command line.
 */
export const launchCommands = {
  'agent.list': { on: 'host', by: 'person', about: 'Which of Claude, Codex and Antigravity are on this computer, and the one that the studio started.', input: z.object({}) },
  'agent.look': { on: 'host', by: 'person', about: 'Looks again which of them are on this computer, for a person who has just installed one.', input: z.object({}) },
  'agent.signed': { on: 'host', by: 'person', about: 'Whether somebody is signed in to one of them. The program answers that itself. Nothing about the account comes back.', input: z.object({ program: z.enum(PROGRAMS) }).strict() },
  'agent.models': { on: 'host', by: 'person', about: 'Which models and how much effort one of them offers. It asks the program itself.', input: z.object({ program: z.enum(PROGRAMS) }).strict() },
  'agent.start': { on: 'host', by: 'person', about: 'Starts one of them. It uses the account that is signed in there. It takes the waiting task. Without a model or an effort the program takes its own.', input: z.object({ program: z.enum(PROGRAMS), model: model.optional(), effort: z.enum(EFFORTS).optional(), nativeSound: z.boolean().optional() }).strict() },
  'agent.stop': { on: 'host', by: 'person', about: 'Stops the agent that the studio started, and nothing else.', input: z.object({}) },
} as const;
