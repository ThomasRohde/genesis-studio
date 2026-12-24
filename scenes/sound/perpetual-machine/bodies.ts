import { defineBody } from '@genesis/sound';

/** What rings when it is touched. The pitch follows from the size and the material, as in a real bar. */
export const plate = defineBody({
  id: 'plate', title: 'Steel plate', material: 'steel',
  values: { thick: 4, long: 100, ring: 0.12 },
});

export const trough = defineBody({
  id: 'trough', title: 'Brass ring', material: 'brass',
  values: { thick: 9, long: 260, ring: 0.09 },
});

export const jewel = defineBody({
  id: 'jewel', title: 'Sapphire seat', material: 'sapphire',
  values: { thick: 1.2, long: 62, ring: 0.05 },
});

export const bars = defineBody({
  id: 'bars', title: 'Glass bars', material: 'glass',
  values: { thick: 6, long: 334, ring: 2.4 },
});
