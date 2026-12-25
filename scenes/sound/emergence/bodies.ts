import { defineBody } from '@genesis/sound';

/** The music stands on D. Dust and breath have no clear note, so their bodies hardly ring. */
export const grit = defineBody({
  id: 'grit', title: 'Dust', material: 'glass',
  values: { thick: 2, long: 64, ring: 0.012 },
});

export const breath = defineBody({
  id: 'breath', title: 'Air between the bodies', material: 'bronze',
  values: { thick: 6, long: 392, ring: 0.25 },
});

export const strand = defineBody({
  id: 'strand', title: 'Strands', material: 'bronze',
  values: { thick: 6, long: 277, ring: 2.2 },
});

export const ember = defineBody({
  id: 'ember', title: 'Embers', material: 'glass',
  values: { thick: 6, long: 236, ring: 2.6 },
});

export const heart = defineBody({
  id: 'heart', title: 'Heart', material: 'bronze',
  values: { thick: 6, long: 554, ring: 3 },
});

export const heat = defineBody({
  id: 'heat', title: 'Heat', material: 'bronze',
  values: { thick: 6, long: 554, ring: 0.7 },
});
