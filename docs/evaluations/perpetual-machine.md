# Perpetual Machine: evaluations

The critic is a separate agent that sees only pictures and video, never the code or earlier scores. Scores run from 1 to 10.

| Criterion | Weight | Round 1 (stills) | Round 2 (draft film) |
|---|---|---|---|
| Composition | 15 | 5 | 7 |
| Lighting and materials | 15 | 6 | 7.5 |
| Motion | 15 | not judged | 6 |
| Geometric richness | 10 | 7 | 9 |
| Originality | 10 | 5 | 7 |
| Emergent or computational complexity | 10 | not judged | 7.5 |
| Technical execution | 10 | 6 | 6.5 |
| Performance | 10 | not judged | measured below |
| Emotional impact | 5 | 4 | 6 |

Verdict of both rounds: not ready for a final render. The average of round 2, without performance, is about 7.1.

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

These changes have not been scored by a critic yet.

## Performance

RTX 4060 Laptop, shared with other work and held back by heat, so these are not best cases.

| What | Result |
|---|---|
| Preview, 1024 × 576 | 27 to 28 ms per frame |
| Path tracing, 960 × 540 at 64 samples | 13.5 to 18.5 s before, 4.4 to 6.4 s after parts are placed once per shutter moment instead of once per sample |
| Error of the denoiser at 24 samples, cradle | 22.4 before, 19.1 after (RMS in 8-bit steps, against 320 samples) |
