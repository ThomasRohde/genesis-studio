import { defineBody } from '@genesis/sound';

/** What rings when it is touched. The pitch follows from the size and the material, as in a real bar. */
export const plate = defineBody({
  id: 'plate', title: 'Steel plate', material: 'steel',
  values: { thick: 4, long: 100, ring: 0.12 },
});

export const trough = defineBody({
  id: 'trough', title: 'Brass ring', material: 'brass',
  values: { thick: 9, long: 400, ring: 0.09 },
});

export const jewel = defineBody({
  id: 'jewel', title: 'Sapphire seat', material: 'sapphire',
  values: { thick: 1.2, long: 62, ring: 0.05 },
});

export const bars = defineBody({
  id: 'bars', title: 'Glass bars', material: 'glass',
  values: { thick: 6, long: 334, ring: 2.4 },
});

export const staff = defineBody({
  id: 'staff', title: 'Balance staff', material: 'steel',
  values: { thick: 5, long: 150, ring: 0.16 },
});

export const crystal = defineBody({
  id: 'crystal', title: 'Ruby', material: 'sapphire',
  values: { thick: 4.2, long: 271, ring: 1.6 },
});

export const pins = defineBody({
  id: 'pins', title: 'Lit pins', material: 'glass',
  values: { thick: 6, long: 236, ring: 3 },
});
