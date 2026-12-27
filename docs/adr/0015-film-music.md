# 0015 · Music belongs to the film

The carillon finishes before the camera reaches the orrery. A melody has to cross the cut, keep time with the gears and continue through a hold. A scene score follows the piece of picture that is used. A recording carries a performance but loses the ability to move one note or change its instrument.

## Decision

Allow the source of an independent mixer track to be a phrase. Store the notes, tempo, instrument, envelope and room settings in the existing cut. The first beat of the phrase sits at `at - from` on the film clock. The track still owns its placement, gain, fades, mute and level keys. A melody survives a recut in the same position. Use a scene score for a sound that should move with a shot.

Compile a phrase with the same sound code that plays a `definePhrase` part. The editor sends numbers to a local worker to hear draft notes. On export the host compiles the saved notes and plays them in the cancellable score worker. Key the cached audio by sound engine, phrase and source duration. The pictures need no new pixels when a note changes.

A source can cover up to five minutes at a time including any trimmed head. This bounds the stereo buffer held by the synthesizer. Write the next passage as a separate cue. The film ledger, takes, packages and delivery manifest already contain the mix. There is no second song file to put back together on another machine.

## Consequences

The editor previews one page of notes or a selected note before the fader. Hear the saved track in the Mixer to include held notes, room tails, fades and every other sound. This local synthesis uses no recording. The same receipt, review and disclosure rules still apply to all recorded sources.
