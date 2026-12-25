/** The Library from the simple to the large, because somebody who makes a first thing needs a shape and a material before a cathedral. */
export const SHELVES: readonly { readonly name: string; readonly has: readonly string[] }[] = [
  { name: 'Shapes', has: ['shape'] },
  { name: 'Materials', has: ['material'] },
  { name: 'Light and room', has: ['lighting', 'surroundings'] },
  { name: 'Cameras', has: ['camera'] },
  { name: 'Nature', has: ['world', 'simulation'] },
  { name: 'Large pieces', has: ['mechanism', 'geometry', 'implicit', 'optics', 'motion'] },
  { name: 'More', has: [] },
];
/** Inside a shelf these come first. */
const FIRST = ['shape.sphere', 'shape.box', 'shape.cylinder', 'shape.text', 'shape.torus', 'lighting.product-studio', 'lighting.daylight-studio', 'surroundings.room', 'camera.orbit', 'material.stock'];
const place = (id: string): number => { const i = FIRST.indexOf(id); return i < 0 ? FIRST.length : i; };

export function shelved<G extends { readonly id: string; readonly category: string }>(all: readonly G[]): { readonly name: string; readonly parts: readonly G[] }[] {
  const of = (g: G): string => SHELVES.find((x) => x.has.includes(g.category))?.name ?? 'More';
  return SHELVES.map(({ name }) => ({ name, parts: all.filter((g) => of(g) === name).sort((a, b) => place(a.id) - place(b.id)) })).filter((x) => x.parts.length);
}
