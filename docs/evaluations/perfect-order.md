# Perfect Order: critique and changes

Each round has a new critic, a separate agent that sees only pictures, never the code or earlier scores. Scores run from 0 to 10. The critics saw sheets and stills, not playback, so rhythm and flicker are inferred. Performance was not judged, and the total is scaled over the other 90 points.

| Criterion | Weight | Round 1 | Round 2 | Round 3 | Round 4 |
|---|---|---|---|---|---|
| Composition | 15 | 5.5 | 6.5 | 6.5 | 6 |
| Lighting and materials | 15 | 5 | 6.5 | 6 | 6 |
| Motion | 15 | 6 | 6.5, provisional | 6, provisional | 6, provisional |
| Geometric richness | 10 | 6 | 6 | 6.5 | 6.5 |
| Originality | 10 | 5 | 5.5 | 5.5 | 5.5 |
| Computational complexity | 10 | 6.5 | 6.5 | 7 | 6.5 |
| Technical execution | 10 | 5.5 | 6.5 | 6 | 6 |
| Emotional impact | 5 | 4.5 | 5.5 | 5 | 5.5 |
| **Total** | 90 | **5.6** | **6.3** | **6.1** | **6.0** |

## Round 1

The critic judged the first version (d139a25) from 28 small frames at 48 to 64 samples and three stills at 1280 × 720 with 96 samples. Strongest moments: the closed torus, the torus that opens into arches, and the sorted gradient close up.

| Fault, worst first | Change in the second version |
|---|---|
| Flat light, and background, floor and shadow in one blue-grey band | Darker floor and sky, a lower and warmer sun, the cool window behind the forms as a rim. The sun follows the acts and is strongest when the sun form opens |
| The sorting reads as a flurry, without a front | Lines start further apart, the largest exchanges take longer, and the first one starts at the row nearest to the camera |
| No colour at the climax, only thin gold | The pieces turn back from gold to colour while the rings open, from the inner edge outwards |
| Stepped blur and sparkle on fast arcs | Shutter 0.3 instead of 0.5 of a frame, and rougher gold |
| Torus cut by the frame, a pinched tip on the closing sheet, floor lines like leftovers | Cameras further back, a gentler cascade along the cylinder, and a floor plan inlaid in brass |
| Weakest shot: a half sorted carpet at 2.9 s | Seen from directly above, where the stripes are a clean square |
| The ending resets instead of inviting | The disorder is complete at 28 s. One piece turns over alone in a still field, and it moves again in the first exchange |

## Round 2

A new critic judged the second version from 24 frames of 640 × 360 with 48 samples. Strongest moments: the single piece above its empty place at the end, the tube that bends into a ring, and the swell through the ordered sheet.

| Fault, worst first | Change in the third version |
|---|---|
| The bands from above are still full of wrong colours, so sorted reads as noise | The view from above moves to 8 s, where the last exchanges finish and the clean gradient rests before the cut |
| The opening of the rings is tangled and mostly gold | The rings open in order from two opposite sides, the colour returns earlier, and the camera is higher and further back |
| The return to disorder is muddy and repeats the beginning | It spreads from the middle, the pieces keep their glaze on top, and the camera looks from above |
| The brass lines compete with the rays | The rays land on the spokes, and the lines are weaker |
| One light for 30 seconds | A darker floor, and a sun that wanders and grows warm until the climax |
| Weakest shot: the view from above at 3.75 s | A low camera in front of the breaking rows |
| The single piece shows only gold | It turns its glaze up at the top of its jump, and the field rests for a moment before the loop starts again |

## Round 3

A new critic judged the third version from 24 frames of the same size. The total is 0.2 lower than in round 2. The critics differ in strictness, so a step this small says little. Strongest moments: the ring that peels open at 19.2 to 19.6 s, the single piece above its empty place, and the first frame.

| Fault, worst first | Change in the fourth version |
|---|---|
| An empty set, and light that barely develops | A light for every act: low and raking for the sorting, a dark stage with a hard rim for the ring, a warm swell for the opening |
| Enamel and gold are lost in wide shots | A long strip light whose reflection travels over the pieces. The wide shots themselves remain |
| The climax goes flat in the view from above | One low camera through the whole opening, the whole sun in frame, and one swell that runs out through all rays at once |
| Several groups move at once while sorting | Not changed. The network exchanges in parallel, and that is its nature |
| The brass lines compete with the rays | The square is gone, the spokes are weaker, and the drawing fades while the rings open |
| Weakest shot: the finished pattern from above at 8 s | A low glide over the surface while the last rows land, which runs on into the swell |

## Round 4

After the third round the first pictures of the fourth version showed a floor washed out by the window light, so the stage was made neutral and darker before a new critic saw it. That critic judged 24 small frames and four stills in full HD with 128 samples. Strongest moments: the gold ring at 17.7 s, the finished gradient with its swell at 9.2 to 9.9 s, and the single piece above its empty place.

| Fault, worst first | What was done |
|---|---|
| The open sun is weaker than the ring before it: thin rays on a pale ground | The floor is much darker, most of all while the sun is open. The rays stay thin, because the whole sun must fit in the frame |
| Sorting reads as disorder | Not changed. The network exchanges in parallel, and long exchanges cross half the sheet |
| The opening is tangled at 19.4 s | The camera stands higher from the start |
| Empty staging in wide shots | Not changed |
| The ring touches the lower edge, the folding fan leaves the upper edge | Both are inside the frame now |
| Weakest shot: the first half of the return to disorder | The camera starts closer |

The pale ground that every round complained about came from the sheen of the floor and not from its colour. At a refractive index of 1.5 it reflects 4 % of a strong sun, however dark it is painted. Four times less colour took one spot of the floor at 21.15 s from 123 to 113 of 255. An index of 1.2 took it to 57.

After the first round the total stays near 6. The faults that come back in every round, the unruly look of the sorting and the bare stage, belong to the idea of the scene and not to its settings. The corrections after round 4 were first judged in the comparison below.

## Blind comparison: a disorder with a rule

The complaint that sorting looks unruly is answered by another disorder. Until now a coin decided for every pair whether it trades places. With the parameter `disorder` set to `weave`, whole rows move and the number of a row decides in which stages, so half of all rows rest in every stage. The network, its collisions and its times are the same.

A new critic saw 24 stills of both versions at the same moments, 640 by 360 with 48 samples, named A and B in an order decided by chance, and was not told how they differ.

| | Coins | Weave |
|---|---|---|
| Composition | 6 | 7 |
| Clarity of the choreography | 4.5 | 7 |
| Precision and satisfaction | 5 | 7 |
| Colour and light | 7 | 7 |
| Originality | 6 | 6.5 |
| Overall | 5.5 | 7 |

The critic calls the weave clearly better, because rows peel off and travel as units, and the last rows close like a zip at 8.1 s. It is what the scene uses now. The coins did two things better: a start in real disorder makes the finished gradient a larger reward, and their colours blend more finely.

| Fault that remains, worst first | What was done |
|---|---|
| The colours form a patchwork at 5.3 to 6.8 s and 24.9 to 25.5 s | In the short stages every second row moves now, instead of eight neighbours together, so the colours interlock. Seen in six stills between 5.3 and 25.5 s: the colours blend |
| Too many layers move at once at 4.3 and 26.5 s | Not changed |
| The folding fan leaves the upper edge at 22.8 s, in both versions | The camera stands further back and rises with the fan. Seen in stills at 22, 22.4, 22.8 and 23.4 s: the fan stays in the frame |

One critic compared one set of stills, so the scores are no measure of the film. Three clips of the weave, 960 by 540 with 24 samples, show even camera steps at about 1.5, 23.1 and 27.3 s, seen in single frames next to each other and before the camera at 22 to 23 s was changed.

Not checked: the whole film in motion, and flicker of the gold rims at full sampling.
