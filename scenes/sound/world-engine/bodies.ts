import { defineBody } from '@genesis/sound';

/** The music stands on D. Rock, water and air have no clear note, so their bodies are short or very low. */
export const depth = defineBody({
  id: 'depth', title: 'Rock below', material: 'bronze',
  values: { thick: 3.4, long: 520, ring: 1.6 },
});

export const throat = defineBody({
  id: 'throat', title: 'Conduit', material: 'bronze',
  values: { thick: 5.4, long: 480, ring: 0.35 },
});

export const air = defineBody({
  id: 'air', title: 'Heavy air', material: 'steel',
  values: { thick: 3.4, long: 560, ring: 2.8 },
});

export const stone = defineBody({
  id: 'stone', title: 'Stone', material: 'glass',
  values: { thick: 12, long: 260, ring: 0.05 },
});

export const water = defineBody({
  id: 'water', title: 'Water', material: 'glass',
  values: { thick: 8, long: 150, ring: 0.035 },
});

export const vapour = defineBody({
  id: 'vapour', title: 'Steam', material: 'sapphire',
  values: { thick: 9, long: 130, ring: 0.03 },
});

export const bronze = defineBody({
  id: 'bronze', title: 'Ring of the hours', material: 'bronze',
  values: { thick: 6, long: 277, ring: 3.2 },
});

export const dawn = defineBody({
  id: 'dawn', title: 'Morning bells', material: 'glass',
  values: { thick: 6, long: 334, ring: 4 },
});
