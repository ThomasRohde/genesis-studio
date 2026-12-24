# World Engine: evaluations

Rounds 1 to 5 were my own, on stills, and gave no scores. Round 6 had a critic, a separate agent that saw only pictures, never the code. Scores run from 1 to 10.

| Criterion | Weight | Round 6 (test stills) |
|---|---|---|
| Composition | 15 | 6.5 |
| Lighting and materials | 15 | 6 |
| Motion | 15 | 5.5, low certainty: only 4.6 to 9.4 s was seen in sequence |
| Geometric richness | 10 | 7.5 |
| Originality | 10 | 7 |
| Emergent or computational complexity | 10 | 6.5 |
| Technical execution | 10 | 5 |
| Performance | 10 | measured below |
| Emotional impact | 5 | 6.5 |

The average without performance is 6.25.

## Round 6: test stills

The critic saw 13 stills at 960 × 540 (12 with 32 samples, one with 256) and a sheet of 30 small frames of the eruption. The pictures were made from 9451393.

Strongest: the storm lit from within by lightning (16.1 s), and the magma that rises in the cut (3.8 s).

The corrections below were seen only in small processor pictures (320 × 180, coarse weather) so far.

| Finding, most important first | Cause, where known | State |
|---|---|---|
| The outer rainbow is broken in two, and rain and bows stop at hard edges (21.4, 22.4 s) | The simulated air ends at 104 units, below the top of the outer bow | Outer bow almost gone, rain fades at its sides |
| The rainbow looks like a sticker | Too bright, and its colours hardly overlapped | About 30% less bright, colours overlap |
| The rain has no source | It was drawn without a cloud | A cloud above the shower |
| Brown cloud smears over the sunrise (18.7 s) | The storm dissolved too late | It clears about a second earlier |
| The steam is an upright marshmallow (11.6 s) | No wind | Air streams from the sea to the mountain and carries it up the slope |
| The first burst is a smooth ball on a ribbed cylinder (5.5 to 6.2 s), without rocks | A fast jet stretches the pattern that travels with the air | A pattern of its own for the root of the column, and glowing rocks on parabolas |
| The sky is always black, so the day cannot be read | It was empty space | A dome whose colours follow the clock |
| The eruption leaves no trace in the forest | Lava was overgrown from 19.4 s on | Black lava stays until 21.6 s |
| Small clouds are alike, and one covers the magma (7.5 s) | Eight clouds near the middle | Six larger ones further out, gone soon after the blast |
| A ghost of lines in the front water (22.4 s), a speckled strip at the rim (0.8 s) | Mirror images of the bronze ring in the wall of the sea. The strip needs more than 32 samples | Unchanged |
| A straight line under the cap of ash (9.2 s) | The shadow of the flat cap, with the sun 9 degrees high | Unchanged |

## Performance

RTX 4060 Laptop, shared with other work and held back by heat, so these are not best cases.

| What | Result |
|---|---|
| Still, 960 × 540, 32 samples, full weather | 5 to 16 s, and 19 to 35 s for the first one with setup |
| Still, 960 × 540, 256 samples | 39 s |
| 60 frames, 480 × 270, 12 samples | 4 min 7 s |
