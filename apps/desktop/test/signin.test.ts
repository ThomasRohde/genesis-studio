import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, normalize } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PROGRAMS } from '../../../packages/agent/src/launch-commands.ts';
import { programs } from '../../../packages/agent/src/launch.ts';
import { ORDERS } from '../src/orders.ts';
import { agentFolders, isThere, lineOf, SIGNINS, withAgents } from '../src/signin.ts';

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'signin-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('knows a sign-in for each agent that the studio starts, and an order for it', () => {
  expect(Object.keys(SIGNINS).sort()).toEqual([...PROGRAMS].sort());
  expect(ORDERS.filter((o) => o.startsWith('agents.signin.')).map((o) => o.slice(14)).sort()).toEqual([...PROGRAMS].sort());
});
it('puts only fixed words on the command line', () => { for (const a of PROGRAMS) expect(lineOf(a)).not.toMatch(/[%^!|<\n]|\\/); });
it('finds an agent that was installed after the start, and keeps the order of the person', () => {
  const env = { APPDATA: join(dir, 'roaming'), LOCALAPPDATA: join(dir, 'local'), ProgramFiles: join(dir, 'programs') }, path = withAgents(`${join(dir, 'own')}${delimiter}`, env);
  expect(path.split(delimiter)[0]).toBe(join(dir, 'own'));
  expect(isThere('codex', join(dir, 'roaming/npm'))).toBe(false);
  mkdirSync(join(dir, 'roaming/npm'), { recursive: true }); writeFileSync(join(dir, 'roaming/npm/codex.cmd'), '');
  expect(isThere('codex', join(dir, 'roaming/npm'))).toBe(true);
  expect(isThere('codex', 'roaming/npm')).toBe(false);
  expect(withAgents(agentFolders(env).join(delimiter), env)).toBe(agentFolders(env).join(delimiter));
});
it('has the same pages and the same words for signing in as the studio, so that no page of ours is asked about', () => {
  for (const p of programs) expect([p.id, SIGNINS[p.id].page, SIGNINS[p.id].command]).toEqual([p.id, p.page, [p.shell, ...p.login].join(' ')]);
});
it.runIf(process.platform === 'win32')('looks in every place where the studio finds an agent', () => {
  const folders = agentFolders().map((f) => f.toLowerCase());
  for (const p of programs) for (const f of p.places()) expect(folders).toContain(normalize(f).toLowerCase());
});
