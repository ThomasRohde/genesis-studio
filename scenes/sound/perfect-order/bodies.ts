import { defineBody } from '@genesis/sound';

/** Everything is tuned to D. A glazed piece is small and bright, the floor below the sheet is wide and low. */
export const tile = defineBody({
  id: 'tile', title: 'Glazed tile', material: 'glass',
  values: { thick: 6, long: 334, ring: 0.4 },
});

export const floor = defineBody({
  id: 'floor', title: 'Table', material: 'bronze',
  values: { thick: 6, long: 554, ring: 0.7 },
});

export const bell = defineBody({
  id: 'bell', title: 'Small bells', material: 'glass',
  values: { thick: 6, long: 236, ring: 1.8 },
});

export const gong = defineBody({
  id: 'gong', title: 'Closed ring', material: 'bronze',
  values: { thick: 6, long: 554, ring: 6 },
});

export const gold = defineBody({
  id: 'gold', title: 'Gilded side', material: 'brass',
  values: { thick: 5, long: 247, ring: 2.6 },
});
