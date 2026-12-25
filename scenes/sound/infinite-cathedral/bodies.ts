import { defineBody } from '@genesis/sound';

/** Everything stands on D. A hall that is three times smaller sounds an octave and a fifth higher. */
export const bourdon = defineBody({
  id: 'bourdon', title: 'Great bell', material: 'bronze',
  values: { thick: 6, long: 554, ring: 8 },
});

export const choir = defineBody({
  id: 'choir', title: 'Small bells', material: 'bronze',
  values: { thick: 6, long: 554, ring: 5 },
});

export const pane = defineBody({
  id: 'pane', title: 'Window glass', material: 'glass',
  values: { thick: 6, long: 236, ring: 2.4 },
});
