# 0011 · Sound on the film clock

The sequence already knows when each source frame appears. A score knows about contact, motion and the position of the listener in a scene. A third clock would let them drift.

## Decision

Store the mix with the cut. Derive a scene lane for each clip with sound, keyed by clip id. A split inherits its levels at the new edges. A fade that is longer than its piece runs on in the next one: `before` and `after` on the link count the frames of the sound on the other side of the join. A new fade on a piece replaces that. A duplicated shot receives a separate set of controls. By default a dissolve fades the two scores with the picture. Leads and tails use neighbouring source time when it exists. An image hold does not repeat the last audio sample.

Independent tracks refer either to a scene score or to the digest and origin of a recording in Studio. Their placement and gain curves follow film time. They can span many shots. A score-only scene can play throughout a film without appearing in the sequence. A take freezes the text of the score. A package includes unique recordings needed by the selected takes. Each recording requires its own selection in the receiving window before anything is installed.

For export, perform the captured score in the restricted sound worker. A linked performance uses the chosen camera as the ear. An independent one uses the scene's normal camera path. Cache stereo floats by the score, scene, engine and generator inputs. Decode approved recordings locally. Count frame boundaries at 48 kHz from the origin. Read contiguous split samples once. Add levels in half-second blocks. A second pass applies a single attenuation if needed to leave 1 dB of headroom. Report it, the raw count of over-range channel samples, sample peak and integrated loudness. This is a sample peak limit. It does not predict inter-sample peaks after lossy encoding.

Auditions, solo and A/B are local to the editor. Save WAV and Export film always use the current edit, including mute and excluding solo. A recording in an audible lane is named by kind in the film, its metadata and Renders. The WAV carries its own comment. A mix change never invalidates picture samples.

## Consequences

The film remains editable after all auditions and cached performances are discarded. Scene playback, film preview and audio mastering reuse the same procedural engine. The GPU does no audio work. Preparing a first listen can take several seconds. The source worker still holds one scene performance in memory. Long projects benefit from short scenes. A deliberate final mix has a reproducible cue sheet, while a generic comparison of an older movie remains available through `sound.remix`.
At a continuous cut between cameras, interpolate the previous and next performances over four milliseconds. A split with the same performance and level stays sample-contiguous. For Space and clicks, stop an audition before anything else. The explicit film controls choose film playback separately.

Studio keeps up to 1 GiB of cached score performances and 512 MiB of auditions. When the respective folders are used again, remove older pairs after seven days or as required to fit the budget. Active readers and the last two choices of each open window can temporarily exceed the limit. Saved mixes and recordings live elsewhere.
