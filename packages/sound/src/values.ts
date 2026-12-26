/** Everything a person or an agent can turn, with what it does to the ear. Ranges are limits, not advice. */
export interface ValueSpec { readonly label: string; readonly min: number; readonly max: number; readonly unit?: string; readonly whole?: boolean; readonly log?: boolean; readonly says: string }

const level: ValueSpec = { label: 'Level', min: 0, max: 1, says: 'How loud this sound is in the mix. It changes nothing about its colour.' };
const hardness: ValueSpec = { label: 'Hardness', min: 0, max: 1, says: 'How hard the two surfaces are. Hard surfaces touch for a shorter time, and a short touch wakes the high partials. Lower is softer and darker.' };

export const SPECS = {
  strike: {
    hardness, level,
    uneven: { label: 'Unevenness', min: 0, max: 1, says: 'How much one contact differs from the next. No two teeth are cut quite alike. Zero sounds like a machine gun.' },
  },
  roll: {
    grain: { label: 'Grain', min: 0.01, max: 0.5, unit: 'mm', log: true, says: 'Size of the roughness that the moving part runs over. Coarse grain rumbles, fine grain hisses. The speed comes from the scene.' }, level,
  },
  melody: {
    every: { label: 'Every', min: 1, max: 24, whole: true, says: 'Plays on every so many events of the machine. A larger number gives a slower melody.' },
    stride: { label: 'Stride', min: 1, max: 8, whole: true, says: 'How many steps of the scale lie between one note and the next. One climbs, larger numbers leap.' }, hardness, level,
  },
  phrase: {
    level,
    tempo: { label: 'Tempo', min: 20, max: 300, unit: 'bpm', says: 'Beats per minute. Higher numbers play the same notes faster.' },
    attack: { label: 'Attack', min: 0.001, max: 4, unit: 's', log: true, says: 'Time to reach full strength. Long attacks soften the beginning of each note.' },
    release: { label: 'Release', min: 0.01, max: 10, unit: 's', log: true, says: 'Time to fall silent after the end of each note.' },
    colour: { label: 'Colour', min: 0, max: 1, says: 'How much of the upper harmonics to hear. Dark at zero, clear and bright at one.' },
  },
  bar: {
    thick: { label: 'Thickness', min: 0.3, max: 30, unit: 'mm', log: true, says: 'A thicker bar is stiffer and sounds higher. Twice as thick is one octave up.' },
    long: { label: 'Length', min: 10, max: 600, unit: 'mm', log: true, says: 'A longer bar sounds lower. Twice as long is two octaves down.' },
    ring: { label: 'Ringing', min: 0.01, max: 8, unit: 's', log: true, says: 'Time until the tone has faded by 60 decibels. High partials fade sooner. Short is a tick, long is a bell.' },
  },
  room: {
    decay: { label: 'Decay', min: 0.1, max: 8, unit: 's', log: true, says: 'Time until the room is silent again. A watch case has almost none, a stone hall has seconds.' },
    amount: { label: 'Amount', min: 0, max: 1, says: 'How much of the room is heard beside the direct sound. More moves the machine away from the ear.' },
  },
  mix: {
    level: { label: 'Level', min: 0, max: 1, says: 'How loud everything is together. The highest peak should stay under 0 decibels.' },
    distance: { label: 'Distance', min: 0, max: 1, says: 'How much the camera decides what is loud. At one, a part twice as far away is half as loud. At zero, the picture plays no part.' },
  },
} as const satisfies Record<string, Record<string, ValueSpec>>;
export type Family = keyof typeof SPECS;
export type ValuesOf<F extends Family> = { readonly [K in keyof (typeof SPECS)[F]]: number };
