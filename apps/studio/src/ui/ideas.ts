/** Things to ask an agent for. `short` stands on the button, and `words` is the whole task, which the person can edit before sending. */
export interface Idea { readonly short: string; readonly words: string }

export const IDEAS: readonly Idea[] = [
  { short: 'A film in three notes', words: 'Make an editable six-second film in three shots. Let a glint of red in Perpetual Machine turn into a gleaming brass wheel. Land a different musical note on each cut, then preview and review the film.' },
  { short: 'A copper flower that opens and closes', words: 'Make a mechanical flower of brushed copper and glass that opens and closes, standing in soft evening light.' },
  { short: 'A lighthouse of glass in a storm', words: 'Make a lighthouse of glass on a black rock in a storm. Heavy waves break around it, its warm lamp turns slowly, and its light runs through the glass and over the water. The camera circles it slowly, and the scene loops.' },
  { short: 'A marble run that never stops', words: 'Make a marble run of polished brass and dark wood on which steel balls and one ruby ball roll for ever: a spiral, a loop and a lift that carries them back up. Every ball stays on its track. The scene loops without a visible seam.' },
  { short: 'A paper city that unfolds at dusk', words: 'Make a small city of white folded paper that unfolds out of a flat sheet, house by house, and lights warm windows as the evening comes. At the end it folds up again, so that the scene loops.' },
  { short: 'A coral reef of blown glass', words: 'Make a coral reef in which everything is blown glass in clear, warm colours: corals, anemones that sway, and a small school of fish that swims through. Light falls from above and draws moving patterns on the ground.' },
  { short: 'A clockwork solar system', words: 'Make an orrery: a brass clockwork that carries planets of polished stone round a glowing sun. The gears really mesh and drive the arms, each planet has a stone of its own, and one of them has a ring. The scene loops.' },
  { short: 'A wave of ten thousand dominoes', words: 'Make ten thousand dominoes in a large spiral that fall in one long wave and then rise again. Give them one colour that changes slowly along the spiral, and let the camera follow the wave from close above.' },
  { short: 'A tiny island in a bottle', words: 'Make a glass bottle that lies on a dark wooden table with a tiny island in it: a hill with trees, a hut with a lit window, a beach, and a sea with small waves. The camera moves close enough to look inside.' },
  { short: 'The word HELLO, overgrown with ivy', words: 'Set the word HELLO in large gold letters on a stone floor, and let ivy grow over it leaf by leaf until only the edges of the gold are seen. Warm light comes from the side.' },
  { short: 'A music box with a dancer', words: 'Make an open music box of dark lacquer and gold. Its pinned cylinder turns and plucks a steel comb, and a small porcelain dancer turns with it in front of a mirror. The camera begins at the comb and rises to the dancer.' },
  { short: 'Lanterns that rise over a lake', words: 'Make hundreds of paper lanterns that rise from a still lake at night, each with a warm light that flickers. The water mirrors them, hills stand dark behind, and the camera floats low over the water.' },
  { short: 'A chess game played by candlelight', words: 'Make a chess board with pieces of clear and smoky glass, lit by three candles whose flames move a little. Play five moves of a real game, slowly, each piece lifted and set down softly. The depth of field is shallow.' },
];
/** `n` ideas from the place `at` on, and from the start again after the last one. */
export const ideasFrom = (at: number, n: number): readonly Idea[] => Array.from({ length: Math.min(n, IDEAS.length) }, (_, i) => IDEAS[(at + i) % IDEAS.length]);
