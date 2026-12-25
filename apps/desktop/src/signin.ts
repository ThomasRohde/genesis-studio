import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

/** The agents that the studio can start, and how each one signs a person in. The words are fixed, so nothing from a page gets into a command. */
export const SIGNINS = {
  claude: { name: 'Claude', command: 'claude auth login', page: 'https://code.claude.com/docs/en/setup' },
  codex: { name: 'Codex', command: 'codex login', page: 'https://developers.openai.com/codex/cli' },
  antigravity: { name: 'Antigravity', command: 'agy login', page: 'https://antigravity.google/docs/cli/install' },
} as const;
export type Agent = keyof typeof SIGNINS;

/** Where the agents install themselves. A program keeps the PATH of its start, so without these it would not see an agent that came later. */
export function agentFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  if (process.platform !== 'win32') return [join(homedir(), '.local/bin')];
  const { APPDATA: roaming, LOCALAPPDATA: local, ProgramFiles: programs } = env;
  return [join(homedir(), '.local\\bin'), ...(roaming ? [join(roaming, 'npm')] : []), ...(local ? [join(local, 'agy\\bin'), join(local, 'Programs\\OpenAI\\Codex\\bin'), join(local, 'Microsoft\\WinGet\\Links')] : []), ...(programs ? [join(programs, 'nodejs')] : [])];
}
/** The person's own order counts first. */
export function withAgents(path: string, env?: NodeJS.ProcessEnv): string {
  const there = path.split(delimiter), same = (a: string, b: string): boolean => a.replace(/[\\/]+$/, '').toLowerCase() === b.toLowerCase();
  return [...there.filter(Boolean), ...agentFolders(env).filter((f) => !there.some((x) => same(x, f)))].join(delimiter);
}
export const isThere = (a: Agent, path: string): boolean => { const name = SIGNINS[a].command.split(' ')[0]; return path.split(delimiter).filter(isAbsolute).some((d) => [`${name}.exe`, `${name}.cmd`].some((f) => existsSync(join(d, f)))); };

/** The line for the terminal. All of it is fixed text. */
export const lineOf = (a: Agent): string => `start "Sign in to ${SIGNINS[a].name}" cmd.exe /d /s /c "echo Sign in to ${SIGNINS[a].name} here. Then go back to Genesis Studio. & echo. & ${SIGNINS[a].command} & echo. & echo You can close this window. & pause >nul"`;
/** Opens a terminal in which the agent asks the person to sign in. The studio sees nothing of it. False when the agent is not on this computer. */
export function signIn(a: Agent, from: NodeJS.ProcessEnv): boolean {
  // The person signs in to their own account, not to a session or a key of the program that started this one.
  const env = Object.fromEntries(Object.entries(from).filter(([k]) => /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|CODEX_HOME)$/i.test(k) || !/^(CLAUDE|ANTHROPIC|CODEX|OPENAI|GEMINI|GOOGLE_API|ANTIGRAVITY)/i.test(k)));
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH', path = withAgents(env[key] ?? '', env);
  if (!isThere(a, path)) return false;
  const shell = join(env['SystemRoot'] ?? 'C:\\Windows', 'System32\\cmd.exe');
  spawn(shell, ['/d', '/s', '/c', `"${lineOf(a)}"`], { env: { ...env, [key]: path }, cwd: homedir(), detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).on('error', (e) => console.error('the terminal did not open', e)).unref();
  return true;
}
