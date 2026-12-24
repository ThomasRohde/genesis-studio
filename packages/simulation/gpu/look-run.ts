import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withPage } from './browser.ts';

/** node packages/simulation/gpu/look-run.ts <scene> <node> <out.png> '[times]' ['{"param": value, "param": [[t, value], ...]}'] */
const [scene, node, out, times, changes = '{}'] = process.argv.slice(2);
const doc = (await import(pathToFileURL(resolve(import.meta.dirname, '../../../scenes', `${scene}.scene.ts`)).href)).default;
const edits = Object.entries(JSON.parse(changes) as Record<string, unknown>).flatMap(([param, value]) => (Array.isArray(value) && Array.isArray(value[0])
  ? [{ op: 'set-track', value: { node, param, keys: (value as [number, number][]).map(([t, v]) => ({ t, value: v, ease: 'smooth' })) } }]
  : [{ op: 'remove-track', node, param }, { op: 'set-param', node, param, value }]));
const liquid = doc.nodes.find((n: { id: string }) => n.id === node)?.generator.startsWith('simulation.liquid');
const result = await withPage(liquid ? 'liquid.html' : 'look.html', 'look', (page) => page.evaluate((q) => (window as unknown as { look: (q: unknown) => Promise<{ png: string; notes: string[] }> }).look(q), { doc, node, times: JSON.parse(times), edits }));
writeFileSync(out, Buffer.from(result.png, 'base64'));
console.log(result.notes.join('\n'));
