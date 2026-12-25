import { extrude, roundCorners, type Outline } from '@genesis/geometry';
import { defineGenerator, GenesisError, p, type InstanceSet, type MeshData } from '@genesis/sdk';
import { moving } from '../instances.ts';
import { dressing, materialOf, place, placing } from './common.ts';
import { CAPITAL, setLine, THINNEST, type Glyph, type Placed } from './letters.ts';

const LONGEST = 400, DEG = Math.PI / 180;

/** One line of flat solid letters for labels, centred on 0. They lie in the xz plane with their feet towards +z. `at` holds the place of each repeat: right and up along the line. */
export function letterRow(text: string, { size, depth, weight = 90, edge = 0 }: { readonly size: number; readonly depth: number; readonly weight?: number; readonly edge?: number }): { sign: string; mesh: MeshData; at: [number, number][] }[] {
  const k = size / CAPITAL, line = setLine(text, { weight, width: 1 }, 0), at = new Map<Glyph, [number, number][]>();
  for (const { glyph: g, x } of line.placed) at.set(g, [...(at.get(g) ?? []), [(x - line.w / 2) * k, 0]]);
  return [...at].flatMap(([g, places]) => g.regions.map((r, i) => { const f = (o: Outline): Outline => o.map(([x, y]) => [x * k, y * k] as const); return { sign: i ? `${g.char}${i + 1}` : g.char, mesh: extrude({ outer: f(r.outer), holes: (r.holes ?? []).map(f) }, { y0: 0, y1: depth, bevel: edge }), at: places }; }));
}

export const solidText = defineGenerator({
  id: 'shape.text', version: '1.0.0', category: 'shape', temporal: 'closed-form',
  title: 'Text', summary: 'Words as solid letters that stand upright and face +z, for titles, signs, logos, labels and numbers.',
  notes: 'The letters are drawn by code: Latin capitals and small letters with accents, Æ Ø Å, digits and common signs. A sign that is not there becomes an empty frame, and a warning names it. Each different sign is one mesh, so long texts stay cheap. Tilt it by -90° to lay it on the floor. Place and angles take keys. The handles in the picture move it.',
  tags: ['letters', 'title', 'type', 'typography', 'font', 'words', 'logo', 'caption', 'sign', 'numbers', '3d text', 'basic shape'], cost: { cookMs: 30, triangles: 20000, instances: 10 },
  params: {
    text: p.text('Genesis', { group: 'Text', description: `Up to ${LONGEST} signs. A new line, or the two signs \\n, starts the next line.` }),
    size: p.float(100, { min: 1, max: 5000, scale: 'log', group: 'Text', description: 'Height of a capital letter.' }),
    depth: p.float(25, { min: 0.1, max: 2000, scale: 'log', group: 'Text', description: 'Thickness from front to back.' }),
    weight: p.float(110, { min: 30, max: 190, group: 'Text', description: 'Thickness of the strokes. 40 is light, 90 normal, 150 bold.' }),
    width: p.float(1, { min: 0.7, max: 1.6, group: 'Text', description: 'Narrow or wide letters. The strokes keep their thickness.' }),
    slant: p.float(0, { min: -30, max: 30, unit: '°', group: 'Text', description: 'Leans the letters to the right.' }),
    align: p.choice('middle', ['left', 'middle', 'right'], { group: 'Text', description: 'What x means for each line: its left end, middle or right end.' }),
    spacing: p.float(0, { min: -0.2, max: 2, group: 'Text', description: 'Extra room between letters, as a part of the size.' }),
    leading: p.float(1.55, { min: 0.8, max: 5, group: 'Text', description: 'From line to line, as a part of the size.' }),
    edge: p.float(0.02, { min: 0, max: 0.15, group: 'Text', description: 'Round edge at front and back, as a part of the size. It catches the light.' }),
    corners: p.float(0, { min: 0, max: 0.1, group: 'Text', description: 'Rounds the corners of the letters, as a part of the size.' }),
    ...placing, y: p.float(0, { min: -2000, max: 2000, group: 'Place', live: true, locked: true, description: 'Of the underside, with the tails of letters such as g. 0 stands on the floor.' }), ...dressing,
  },
  examples: {
    title: { text: 'GENESIS\nSTUDIO', size: 120, weight: 160, spacing: 0.08, material: 'gold' },
    'light and wide': { text: 'horizon', weight: 40, width: 1.5, depth: 6, edge: 0.004, material: 'polished steel' },
    'glass number': { text: '2027', weight: 150, corners: 0.04, edge: 0.05, material: 'glass', color: [0.6, 0.9, 1] },
    danish: { text: 'Rødgrød med fløde', size: 60, material: 'lacquer' },
  },
  inputs: { material: { type: 'material', optional: true, description: 'Takes the place of the material in the settings.' } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, signals: s, inputs, context }) {
    const text = q.text.replace(/\\n/g, '\n').replace(/\r/g, '').normalize('NFC');
    if ([...text].length > LONGEST) throw new GenesisError({ severity: 'error', code: 'shape.text-long', message: `the text has ${[...text].length} signs, and ${LONGEST} is the most`, path: 'params.text', hint: 'use several text nodes' });
    const k = q.size / CAPITAL, known = new Map<string, Glyph>(), hand = { weight: q.weight, width: q.width }, rows = text.split('\n');
    const at = new Map<string, [number, number][]>();
    let low = Infinity, high = 0;
    rows.forEach((row, n) => {
      const line: { placed: Placed[]; w: number } = setLine(row, hand, q.spacing * CAPITAL, known), base = (rows.length - 1 - n) * q.leading * CAPITAL, from = q.align === 'left' ? 0 : q.align === 'right' ? -line.w : -line.w / 2;
      for (const { glyph: g, x } of line.placed) {
        at.set(g.char, [...(at.get(g.char) ?? []), [from + x, base]]);
        for (const r of g.regions) for (const [, y] of r.outer) { low = Math.min(low, y + base); high = Math.max(high, y + base); }
      }
    });
    const missing = [...known.values()].filter((g) => !g.known).map((g) => g.char);
    if (missing.length) context.report('warning', 'shape.no-sign', `the studio has no drawing for ${missing.map((c) => `“${c}”`).join(', ')}, so an empty frame stands there`);
    if (low === Infinity) { context.report('warning', 'shape.no-text', 'the text is empty, so nothing is drawn'); return { outputs: { scene: { kind: 'scene', lights: [], instances: [] } } }; }
    const floor = Math.min(0, low), lean = Math.tan(q.slant * DEG), body = place(s, (high - floor) * k), material = inputs.material ?? materialOf(q, Math.min(q.depth, q.weight * k));
    const finish = (o: Outline): Outline => (q.corners > 0 ? roundCorners(o, q.corners * q.size) : o);
    const shape = (g: Glyph): MeshData[] => g.regions.map((r) => { const f = (o: Outline): Outline => finish(o.map(([x, y]) => [(x + y * lean) * k, y * k] as const)); return extrude({ outer: f(r.outer), holes: (r.holes ?? []).map(f) }, { y0: -q.depth / 2, y1: q.depth / 2, bevel: Math.min(q.edge * q.size, q.depth / 2, q.weight * k * THINNEST), bevelSegments: 5 }); });
    const instances: InstanceSet[] = [...at].flatMap(([char, places]) => shape(known.get(char)!).map((mesh, part) =>
      // An outline lies on the floor when it is made solid, so each sign is stood up here.
      moving(part ? `sign ${char} ${part + 1}` : `sign ${char}`, mesh, material, places.length, (t, i) => body(t).translate(places[i][0] * k, (places[i][1] - floor) * k, 0).rotateX(Math.PI / 2))));
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
