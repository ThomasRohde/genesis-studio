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

## Rounds 5 to 9: small test films of versions 2 to 6

Five test films, 640 × 360 with 16 samples. Each was judged from sheets of pictures by a new critic who saw no code and no earlier verdict. None was approved for the final film. The scores come from drafts and from different critics, so differences of a few tenths mean little.

| Version | Average without performance | Main findings | What followed |
|---|---|---|---|
| 2 | about 6.1 | The last wave begins as a smiling face, then the whole ball glows flat. Dead time, no ending | The wave starts at the crown and cools faster |
| 3 | about 6 | The heart switches on like a lamp and fades too soon. The last nine seconds stand still. Wide shots are cropped | The heart wakes from its centre, the camera comes near, new distances |
| 4 | about 6.3 | From 8 to 9.25 s the shape reads as an animal skull. The ending lights up and then stands still | Another side of the shell at 5 to 9.5 s. The heart sends a ring of light out through the shell while the camera moves back |
| 5 | about 6.4 | The ring peaks at 33 s, and then there is no final image: a second beat starts as the film stops. The opening shows a surface, not single bodies. The first light looks like a burning cigarette (9.5 to 12.25 s). Wide shots repeat one framing | The light moves through the branches from the start. A new last beat holds a lit heart at the end. Other angles at 5 and 12.5 s |
| 6 | about 6.6 | From 24 to 36 s nothing new grows: the same shell, with light passing over it. The flood of light at 31.5 s is larger than the ending and flattens the form. From 12.5 to 17.25 s the shape is lopsided and stands left of the centre | Open, for version 7 |

The critics of versions 4, 5 and 6 all name the close view of light in joining branches (between 18.5 and 23.75 s) as a strongest moment. The critic of version 6 adds the skin that tears into strands (6 to 8 s).

Scores of version 5: composition 6, lighting and materials 6.5, motion 6, geometric richness 7.5, originality 6.5, complexity 7, technical execution 6.5, emotional impact 5.5.

Scores of version 6: composition 6, lighting and materials 7, motion 6, geometric richness 7.5, originality 6.5, complexity 7, technical execution 6.5, emotional impact 6.

Two faults outside this scene were found on the way and corrected: a grid at every second pixel in blurred areas (a26604e), and stills that showed an old state of a simulation after an edit (1f2826a). In version 5, the grid check finds nothing in 60 of the 840 frames. `inspectCamera` finds no jolts, after the camera keys went from 2 or 4 per second to 8. It still warns that the picture moves up to 0.33 widths per second at the start and 0.24 at 22.5 s, which can judder at 24 frames per second. Version 6 has the same results: no grid in 60 of 912 frames, no jolts, and the same warning (0.33 at the start, 0.27 at 22.5 s).

## The owner chose the first film

On 2026-12-25 the owner accepted the film of round 4, and work on version 7 stopped. So `scenes/emergence.scene.ts` is the scene of that film again (c33ed58), and `emergence-vertical` follows it. Version 6 stays as `emergence-lit-heart`.

The code has changed since the film. From reading the differences between c33ed58 and today:

| Part | Then | Now | What the scene does |
|---|---|---|---|
| Sparks | Whole cubes of six grid cells | Ragged balls, about a tenth of the volume, at the same places and times | `sparkSize: 6` fills the whole cube again. Smaller sparks may start fewer fronts |
| Rise of the light | 0.05 of the time to recover | 0.09 | `attack: 0.05` |
| Torch | Did not exist | Off unless a scene uses it | Nothing |
| Bodies, veins, chemistry, seed, lights, cameras | | Unchanged | Nothing |
| Path tracer | | New features that this scene does not use | Nothing |
| Denoiser | Left white specks in blurred areas | Compares light over the blur disc of the lens, and has one more fine pass | The picture has less speckle and may be a little softer in blurred areas. This difference stays |

Checked in pictures on 2026-12-25, at 347d2a2: seven stills (3, 8, 12, 18, 22.5, 27 and 30 s, 1600 × 900, 48 samples) beside the same frames of the film. Shape, light and framing look the same in all seven, single grains and the square patches at 12 s included. At 400 pixels wide, where the noise averages out, they lie 34 to 42 dB apart. An enlargement at 22.5 s shows the only difference that was found: the film has fine speckle in the blurred areas, and the still is smooth there.

Four stills of the vertical scene (1 and 4 s in `dust`, 11 and 13 s in `veins`) are framed well. Its other cameras were not looked at again with this scene, and nobody has seen it move.

## Performance

RTX 4060 Laptop, shared with other work and held back by heat, so these are not best cases.

| What | Result |
|---|---|
| Whole film, 1600 × 900 at 48 samples | 122 minutes for 768 frames |
| Time per frame, average of each two seconds | 3.8 to 14.6 s. During part of the film other renders used the card as well |
| Sort of one million pairs | 5.8 ms |
| Ray-tracing tree of one million bodies | 19.5 ms |
