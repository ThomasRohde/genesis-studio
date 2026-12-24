# Emergence: evaluations

Rounds 1 to 3 were my own, on stills and a small test film, and gave no scores. Round 4 had a critic, a separate agent that saw only pictures of the finished film, never the code. Scores run from 1 to 10.

| Criterion | Weight | Round 4 (first finished film) |
|---|---|---|
| Composition | 15 | 6.5 |
| Lighting and materials | 15 | 7 |
| Motion | 15 | 6, low to medium certainty |
| Geometric richness | 10 | 7.5 |
| Originality | 10 | 6 |
| Emergent or computational complexity | 10 | 7 |
| Technical execution | 10 | 5.5 |
| Performance | 10 | measured below |
| Emotional impact | 5 | 6 |

The average without performance is 6.5. The verdict was: not ready for a festival. Fix the ending and the visible artefacts first, then tighten the middle.

## Round 4: the first finished film

768 frames, 1600 × 900, 48 samples, denoise 0.8, 1.4 million bodies, source c33ed58. The critic saw sheets with four frames per second, eight full frames and three runs of eight consecutive frames, so rhythm and shimmer are inferred.

Strongest: the skin that thins, tears and becomes strands (6.5 to 8 s), and the ember front that rounds the dark branch in close-up (22 to 24 s).

| Finding, most important first | Cause, where known | State |
|---|---|---|
| The climax lasts about one second and its even glow flattens the form (29.75 to 31.8 s) | Tracks of period, spark and shine | Second version: the fronts die out, a dark breath, then one wave that starts at a chosen place and crosses the coral in about three seconds. Seen in small frames |
| The middle stagnates: similar tubes, distance and cropping (9.5 to 19 s). The cut at 9.5 s reads as a jump | Cameras of `veins` and `claim` | Second version: 2 s shorter, a nearer camera for the veins, single pulses first. Seen in small frames |
| Square patches in the glow (12 s) | Seen in an enlargement. Sparks fired in whole cubes of six grid cells | Sparks are ragged balls now. Not yet compared at full size |
| Fine white speckle in blurred areas (12, 21.5, 27, 31.8 s) | The denoiser kept single bright pixels. Measured: 6.9% of the pixels in the frame at 21.5 s | A new filter brought it to 1.3% but drew halos at blurred outlines against black. f66fc15 corrects that. Error of the frame at 9.6 s against 512 samples: 3.84 with the first filter, 3.07 now |
| The outline looks clipped at the side (14 to 19 s, 30 to 32 s) | Probably a dent in the outer shell, not a wall: the field reaches 126 mm, the shell ends at about 103 mm | The new last camera shows a round outline. The shell itself is unchanged |
| The simple rule is never shown: the film opens on a mass that is already dense | Camera of `dust` | Second version: starts 55 mm in front of single bodies and pulls back in one move. Seen in small frames |

## Performance

RTX 4060 Laptop, shared with other work and held back by heat, so these are not best cases.

| What | Result |
|---|---|
| Whole film, 1600 × 900 at 48 samples | 122 minutes for 768 frames |
| Time per frame, average of each two seconds | 3.8 to 14.6 s. During part of the film other renders used the card as well |
| Sort of one million pairs | 5.8 ms |
| Ray-tracing tree of one million bodies | 19.5 ms |
