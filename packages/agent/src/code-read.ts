import { parseAst } from 'vite';
import type { Diagnostic } from '@genesis/sdk';

/**
 * Reads code without running it. Text from somebody else can end the parser and with it the whole process, so the host never calls
 * `outside` itself. It asks code-apart.ts.
 */
const MOST_FOUND = 20, MOST_IDS = 200;


/** The guides show single quotes and a line for the id. Compact and double-quoted definitions also run. */
function positions(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const m of text.matchAll(/(?:^|[,{])[ \t]*id[ \t]*:[ \t]*(['"])([a-z0-9-]{1,80}(?:\.[a-z0-9-]{1,80}){1,8})\1/gm)) {
    if (!found.has(m[2])) found.set(m[2], m.index);
    if (found.size === MOST_IDS) break;
  }
  return found;
}
export function idsIn(text: string): string[] { return [...positions(text).keys()]; }

export function generatorsIn(text: string): { readonly id: string; readonly title: string }[] {
  return [...positions(text)].map(([id, at]) => {
    const title = /\btitle\s*:\s*(['"])((?:(?!\1)[^\\\n]|\\.){1,200})\1/.exec(text.slice(at, at + 4000));
    return { id, title: title?.[2].replace(/\\(['"])/g, '$1') ?? id };
  });
}

/** What reaches out of a picture: the page, the network, storage, and code made from text. No generator needs any of it. */
const OUTSIDE = new Set(['window', 'document', 'globalThis', 'self', 'top', 'parent', 'frames', 'opener', 'location', 'history', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'RTCPeerConnection', 'Worker', 'SharedWorker', 'BroadcastChannel', 'MessageChannel', 'postMessage', 'open', 'eval', 'Function', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'process', 'require', 'Image', 'Audio', 'Date', 'performance', 'crypto']);
interface Node { readonly type: string; readonly start: number; readonly [key: string]: unknown }
/**
 * Saved code runs in the studio's own page, so an agent's code may not name what leads out of it. This stops what is written
 * by mistake or on a bad idea. It is no wall against somebody who hides a name on purpose. A name that the file itself declares is its own.
 */
export function outside(path: string, text: string, score?: readonly string[]): Diagnostic[] {
  const found: { name: string; at: number }[] = [], own = new Set<string>();
  const names = (x: unknown): void => { const n = x as Node | null; if (!n || typeof n !== 'object') return; if (n.type === 'Identifier') own.add(n['name'] as string); else if (n.type === 'ObjectPattern') for (const p of n['properties'] as Node[]) names(p['value'] ?? p['argument']); else if (n.type === 'ArrayPattern') for (const e of n['elements'] as unknown[]) names(e); else if (n.type === 'AssignmentPattern') names(n['left']); else if (n.type === 'RestElement') names(n['argument']); };
  const walk = (x: unknown, parent: Node | null, key: string): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y, parent, key); return; }
    if (typeof x !== 'object' || x === null || typeof (x as Node).type !== 'string') return;
    const n = x as Node;
    if (score) {
      // Only a sibling in this exact score or a Studio sound dependency may be loaded.
      if (['ImportDeclaration', 'ExportAllDeclaration', 'ExportNamedDeclaration'].includes(n.type) && n['source']) {
        const from = (n['source'] as { value?: string }).value;
        if (!from || (from !== '@genesis/sound' && from !== '@genesis/sdk' && !score.some((f) => from === './' + f))) {
          found.push({ name: 'outside import', at: n.start });
        }
      }
      if (n.type === 'TSImportEqualsDeclaration' || n.type === 'MetaProperty') found.push({ name: 'external module access', at: n.start });
    }
    // Types never run.
    if (n.type.startsWith('TS') && !['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression', 'TSEnumDeclaration', 'TSEnumBody', 'TSEnumMember'].includes(n.type)) return;
    if (n.type === 'VariableDeclarator') names(n['id']);
    if (n.type.includes('Function')) { names(n['id']); for (const p of n['params'] as unknown[]) names(p); }
    if (n.type === 'ImportExpression') found.push({ name: 'import()', at: n.start });
    if (n.type === 'Identifier') {
      const label = (key === 'property' && parent?.type === 'MemberExpression' && !parent['computed']) || (key === 'key' && !parent?.['computed']), name = n['name'] as string;
      if (label ? name === 'constructor' && parent?.type === 'MemberExpression' : OUTSIDE.has(name)) found.push({ name, at: n.start });
      return;
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'type') walk(v, n, k);
  };
  // The type checker says it better when the text is no TypeScript.
  let tree: unknown;
  try { tree = parseAst(text, { lang: 'ts' }); } catch {
    return score ? [{ severity: 'error', code: 'sound.syntax', message: 'The sound code cannot be read.', path: `${path}:1:1` }] : [];
  }
  walk(tree, null, '');
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  let line = 0;
  return found.filter((f) => !own.has(f.name)).sort((a, b) => a.at - b.at).slice(0, MOST_FOUND).map(({ name, at }) => {
    while (line + 1 < starts.length && starts[line + 1] <= at) line++;
    return { severity: 'error', code: 'source.outside-name', message: score ? `Check “${name}” in this sound file` : `"${name}" has no place in the code of a picture`, path: `${path}:${line + 1}:${at - starts[line] + 1}`, hint: ['Date', 'performance', 'setTimeout', 'setInterval', 'requestAnimationFrame'].includes(name) ? 'motion is a function of the time t that sample gets' : name === 'crypto' ? 'use context.random' : 'a generator makes everything from its parameters' };
  });
}
