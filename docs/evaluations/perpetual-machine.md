# Perpetual Machine: evaluations

The critic is a separate agent that sees only pictures and video, never the code or earlier scores. Scores run from 1 to 10.

| Criterion | Weight | Round 1 (stills) | Round 2 (draft film) | Round 3 (finished film) |
|---|---|---|---|---|
| Composition | 15 | 5 | 7 | 7 |
| Lighting and materials | 15 | 6 | 7.5 | 8 |
| Motion | 15 | not judged | 6 | 7 |
| Geometric richness | 10 | 7 | 9 | 9 |
| Originality | 10 | 5 | 7 | 7 |
| Emergent or computational complexity | 10 | not judged | 7.5 | 6 |
| Technical execution | 10 | 6 | 6.5 | 6 |
| Performance | 10 | not judged | measured below | measured below |
| Emotional impact | 5 | 4 | 6 | 6 |

Verdict of rounds 1 and 2: not ready for a final render. Verdict of round 3: may be shown as the flagship, **with reservations**. The average without performance is about 7.1 in both rounds 2 and 3. Each round had a new critic who did not see earlier scores, so small differences between rounds mean little.

## Round 3: the finished film

576 frames, 1280 × 720, 96 samples, denoise 2.5. Order: hero, cradle, heart. The cradle shot was rendered before 5280fcb, the other two from bef3672.

Strongest: the ruby in its trough (280 to 300), the light that sweeps over the gear plate (445 to 490), and the cage that turns its face to the camera (555 to 575). No strobing, intersections or dropped frames were found.

| Finding, most important first | State |
|---|---|
| Out-of-focus areas are grainy and ragged, and the pattern changes from frame to frame (216 to 371, 530 to 575) | Open. More samples for the lens, or a denoiser that uses neighbouring frames |
| No dramatic shape: one tempo, no event | Open |
| The opening is the weakest picture: small, central, grey, and the gold wheel hides the balance | Open |
| The loop and the second cut only work, they do not match | Open |
| The last shot is crowded at 372 to 430 and 500 to 545 | Open |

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
