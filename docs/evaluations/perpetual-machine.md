# Perpetual Machine: evaluations

The critic is a separate agent that sees only pictures and video, never the code or earlier scores. Scores run from 1 to 10.

| Criterion | Weight | Round 1 (stills) | Round 2 (draft film) | Round 3 (finished film) | Round 4 (draft of version 2) |
|---|---|---|---|---|---|
| Composition | 15 | 5 | 7 | 7 | 7 |
| Lighting and materials | 15 | 6 | 7.5 | 8 | 8 |
| Motion | 15 | not judged | 6 | 7 | 7 |
| Geometric richness | 10 | 7 | 9 | 9 | 9 |
| Originality | 10 | 5 | 7 | 7 | 7 |
| Emergent or computational complexity | 10 | not judged | 7.5 | 6 | 6 |
| Technical execution | 10 | 6 | 6.5 | 6 | 7 |
| Performance | 10 | not judged | measured below | measured below | measured below |
| Emotional impact | 5 | 4 | 6 | 6 | 6 |

Verdict of rounds 1 and 2: not ready for a final render. Verdict of round 3: may be shown as the flagship, **with reservations**. The average without performance is about 7.1 in both rounds 2 and 3, and 7.2 in round 4, whose verdict was "ready after named small changes". Each round had a new critic who did not see earlier scores, so small differences between rounds mean little.

## Round 4: a draft of version 2

576 frames, 640 × 360, 48 samples. Version 2 starts in the dark, the light swings in and ignites the metal, and the last picture is the first one. Strongest: the gold wheel that blazes against black (22 to 30), the ruby on the wave (280 to 345), the open face of the balance (372 to 402). The loop closes.

The changes below were made after this round and looked at in 38 stills and in a moving test of 12 to 17.5 s, in which the brightness never jumps. They have no score, and get none: round 4 was the last review, and the owner judges the finished film.

Finished film: 576 frames, 1920 × 1080, 128 samples, denoise 2.5, source 10d65fd, rendered in 4 h 37 min on 2026-12-25. Checked by program and by eye: no grid in 60 frames, no frozen frame, no jump in brightness except at the cut at 9 s, and the end meets the start. Polished parts of the balance flash for a single frame when a flat face turns through the light. That is a true reflection, not noise.

| Finding, most important first | What was done |
|---|---|
| The ruby that fills with light is the event, but it is weak and has no visible cause | From 11 to 13 s the room grows quiet. A lamp at the balance throws a ray at the ruby, and red light runs over the pins until the cut (`lighting.ray-to-stone`). The red lamp behind the ruby stands for the light that the ball gathers. It is placed by hand, not traced |
| The blurred cage flashes white at 9.7 to 10.1 s and at 14.3 s | Weaker lamps in the middle shot. In a still at 9.9 s the share of nearly white pixels in the upper part fell from 4.7 to 0.2 % |
| The ruby becomes a flat red disc | The low front lamp, seen through the ball, is almost off at that moment. The lamp at the balance shows as one bright point inside |
| The cage sinks into black, and the blades in front outshine it | More light from the kicker and the strip in the dark, and less on the blades. The blades are still bright |
| The opening in the crown looks like a missing piece | More light on the cam from 5 to 9 s |
| The third shot is cluttered at 17.5 to 18.7 s, and the pace is uniform | Open. The quiet before the ray is a change of pace in the light, not in the mechanism |

## Round 3: the finished film

576 frames, 1280 × 720, 96 samples, denoise 2.5. Order: hero, cradle, heart. The cradle shot was rendered before 5280fcb, the other two from bef3672.

Strongest: the ruby in its trough (280 to 300), the light that sweeps over the gear plate (445 to 490), and the cage that turns its face to the camera (555 to 575). No strobing, intersections or dropped frames were found.

| Finding, most important first | State |
|---|---|
| Out-of-focus areas are grainy and ragged, and the pattern changes from frame to frame (216 to 371, 530 to 575) | Fixed in the denoiser, which now knows the blur of each pixel (1670386, f66fc15) |
| No dramatic shape: one tempo, no event | Version 2 |
| The opening is the weakest picture: small, central, grey, and the gold wheel hides the balance | Version 2 |
| The loop and the second cut only work, they do not match | The loop closes in version 2. The second cut is still a plain one |
| The last shot is crowded at 372 to 430 and 500 to 545 | Better at its start in version 2, still busy at 417 to 450 |

The critic worked from single frames and sheets, not from playback, so rhythm and shimmer are inferred.

## Round 2: findings and what was done

| Finding | Action | Check |
|---|---|---|
| Pins in the cradle shot move half their spacing per frame, so their direction is ambiguous | The camera turns at half the speed of the wave | `experiments/strobe.py`: 0.48 of the spacing became 0.27. The match in the wrong direction fell from 0.67 to 0.38, against 0.69 in the right one |
| The cradle shot does not develop | The ruby now crosses the picture from left to right, in 6.5 s instead of 8 s | Contact sheet |
| The heart shot has no camera intent, and the gold wheel hides the balance | A 137° sweep with a push. The phase of the lyre keeps the wheel behind or beside the cage. The shot ends on the open face of the balance | Contact sheet |
| The plate is too bright behind the cage | Darker ring gear and a deeper key light | Frame at 21 s |
| The hero shot is static | One eased push towards the opening | Contact sheet |
| The opening is hard to read | Larger, more neutral lamp and a more matt cam | Frame at 4 s |
| Shutter | Confirmed at 180° for parts and camera | Code |

Round 3 confirms that the pins no longer run backwards.

## Performance

RTX 4060 Laptop, shared with other work and held back by heat, so these are not best cases.

| What | Result |
|---|---|
| Preview, 1024 × 576 | 27 to 28 ms per frame |
| Path tracing, 960 × 540 at 64 samples | 13.5 to 18.5 s before, 4.4 to 6.4 s after parts are placed once per shutter moment instead of once per sample |
| Error of the denoiser at 24 samples, cradle | 22.4 before, 19.1 after (RMS in 8-bit steps, against 320 samples) |
