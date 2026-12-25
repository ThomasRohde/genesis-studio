import * as z from 'zod';

/** The programs that the studio can start. There is no way to name another one. */
export const PROGRAMS = ['claude', 'codex', 'antigravity'] as const;
export type ProgramId = (typeof PROGRAMS)[number];

/**
 * The start button. All of it is for a person at a studio window. The task does not pass through here: `work.ask` keeps it,
 * and the agent fetches it through the MCP server, so no text from the page ever reaches a command line.
 */
export const launchCommands = {
  'agent.list': { on: 'host', by: 'person', about: 'Which of Claude, Codex and Antigravity are on this computer, and the one that the studio started.', input: z.object({}) },
  'agent.start': { on: 'host', by: 'person', about: 'Starts one of them. It uses the account that is signed in there. It takes the waiting task.', input: z.object({ program: z.enum(PROGRAMS) }).strict() },
  'agent.stop': { on: 'host', by: 'person', about: 'Stops the agent that the studio started, and nothing else.', input: z.object({}) },
} as const;
