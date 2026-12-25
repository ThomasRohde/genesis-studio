# Infinite Cathedral: evaluations

Each round had a new critic, a separate agent that saw only pictures, never the code or earlier scores. Scores run from 1 to 10. The critics saw frames at about half of the final sample count.

| Criterion | Weight | Round 1 (eight stills) | Round 2 (eight stills, sheets of a draft film) | Round 3 (eight stills, sheets of a draft film) | Round 4 (eight stills, sheets of a draft film) |
|---|---|---|---|---|---|
| Composition | 15 | 6 | 6.5 | 7 | 7.5 |
| Lighting and materials | 15 | 6 | 6 | 6.5 | 7 |
| Motion | 15 | 5, very uncertain | 5.5 | 6, uncertain | 6.5, uncertain |
| Geometric richness | 10 | 7 | 7 | 7.5 | 8 |
| Originality | 10 | 6 | 5.5 | 6.5 | 7 |
| Emergent or computational complexity | 10 | 6 | 5.5 | 6.5 | 7 |
| Technical execution | 10 | 5 | 6 | 7 | 7 |
| Performance | 10 | not judged | not judged | not judged | not judged |
| Emotional impact | 5 | 6 | 6 | 6 | 7 |

The average without performance is 5.8 in round 1, 6.0 in round 2, 6.6 in round 3 and 7.1 in round 4. The critics differ in strictness, so small steps say little. Round 3 judged the third version with two changes that were not committed yet: no flare at 1 s and an uneven pace.

## Round 1: findings and what was done

| Finding | Action | Check |
|---|---|---|
| No clear light, many small windows of equal brightness | One beam under each rose, a second one on the doorway that comes next, small windows dimmed | Frames at 0, 2.5 and 15 s |
| Gold glitter on the ribs | None. It is sampling noise and is gone at 300 to 400 samples | Reference renders |
| 5 s has no subject | The camera turns down from the rose sooner, towards a lit doorway | Draft film |
| Star vault looks like wallpaper | Uneven stars, a blue that deepens to the crown, a gilded cornice | Frame at 2.5 s |
| Bites in the large windows | Each window had two panes, and a leaning vault showed both. Panes now need an upright wall | Frame at 2.5 s |
| Dark slots in the glass | The coarsest pane that fits owns the window | Frames at 10 and 12.5 s |

## Round 2: findings and what was done

| Finding | Action | Check |
|---|---|---|
| Flat haze from 5 to 10 s | Thinner air, and a shaft under the rose two bays ahead | Frames at 8, 10 and 12 s |
| The smaller copy is not recognised in time | Warm light on a wall inside it, seen from 8 s. The same wall is full size at 17.5 s | Frames at 8 to 17.5 s |
| Cut windows between the shafts at 15 s | Corners and portal mouldings stay solid | Frame at 15 s |
| The rose looks like a placeholder, with pale crescents | Leaded panes in six sectors, a boss and a border. The crescents were the colour of the outer holes | Frame at 0 s |
| Thin bright lines in the vault | The crown touched the floor above and left a slit. The apex is now 0.655 instead of 0.667 | Frame at 0 s |
| Red marks in the fog | The distant rose, seen from the side. It now has its shaft | Frame at 12 s |
| The sides at 0 s are too dark | The right side is lit by the new warm light. The left side is still dark | Frame at 0 s |

## Round 3: findings and what was done

| Finding | Action | Check |
|---|---|---|
| Viewers do not feel that they enter a smaller copy. They read a side chapel | New path. The camera swings wide to the left and looks through the doorway along the axis of the copy, with the shaft of light inside it in sight from 11 s and its rose from 12 s. The doorway holds the middle of the frame from about 9 s until the camera is through | Frames at 7.5 to 16.5 s, one sight line each to shaft and rose, traced once a second |
| Little changes from 7.5 to 12 s | The turn towards the doorway now happens there | Speed and turn of the camera, second by second |
| Stained glass casts no colour | A blue and an amber light at the windows beside the doorway. They stand in for the glass, which does not light the hall by itself | Frames at 9 to 15 s |
| Empty blue-grey area at 10 s | Out of the frame on the new path | Frame at 10 s |
| 5 s has no clear subject | Not solved. The frame is still a passage between two subjects | Frame at 4.5 s |
| Small windows look scattered | None. They follow from the lattice of halls at each scale | |
| Speckle on dark mouldings | None. It is sampling noise, see round 1 | |

## Round 4: findings and what was done

This was the last round. The critic judged the fourth version (e3f15c2) and understood from 10 s on that the wall is a complete smaller cathedral. That the end is the beginning at a smaller size stayed an inference.

| Finding | Action | Check |
|---|---|---|
| The picture hardly changes from 8.5 to 11.5 s | The camera moves at 0.075 to 0.086 halls per second there, before 0.055 to 0.070 | Speed of the camera, second by second |
| The small nave should draw the eye, not the clipped light pool in the left portal | Shaft under every rose brighter by 40 %. The pool came from the far shaft, which is now 40 % weaker | Lights switched off one at a time, frame at 12.5 s |
| Window beams look like puffs of smoke | The light starts across the width of the window and spreads 14° instead of 26° | Frames at 7.5 to 15 s |
| 5 s is flat and brown | A raking light on the pier to the right, its source hidden from the opening | Frames at 0, 2.5 and 5 s |
| Half a tracery at 17.5 s | The tracery is whole. The edge of a light cone cut it, and the cone is wider now | Render with even light |
| A crossbeam hides the rose at 17.5 s | None. The camera passes under it | |
| Speckle on dark mouldings | None. It is sampling noise, see round 1 | |

The fifth version, with these corrections, has not been scored.

## Does the loop close?

The end of the film is the start at a third of the size. `camera.offset` = 1 at 0 s gives the last pose. At 480 × 270 with 100 samples it differs from the first by 32.5 dB. Two moments 0.05 s apart differed by 26.9 dB in the second version. What remains is mostly noise.

## The final film

Rendered at 10d65fd: 480 frames, 1280 × 720, 24 frames per second, 64 samples, 4 bounces, noise filter 4. It took 4 h 45 min on an RTX 4060 laptop card that slows itself at 85 °C, about 35 s per frame, two planned stops included.

| Check | Result |
|---|---|
| Frames | All 480 are there. Frames rendered again after a stop were identical |
| Grid from the noise filter | 0 of 48 frames, `tools/frames.ts` |
| Step from the last frame to the first | 23.6 dB. The two steps before it are 23.3 and 20.6 dB, the two after it 23.8 and 21.1 dB. The median of all steps is 24.6 dB |
| Looked at | Twelve frames, one every 40, and enlarged crops at 11.5 s |

Samples per pixel were chosen on 48 test frames at 2 s and 13 s, against 96 samples:

| Samples | Seconds per frame | Difference from 96 samples |
|---|---|---|
| 48 | 37.5 and 41.7, card partly shared | 41.5 and 41.3 dB |
| 64 | 34.8 and 34.9 | 42.6 and 42.7 dB |
| 96 | 50.6 and 49.0 | |

Seven bounces instead of four took the same time, and the picture differed by only 58 dB. The scene does not run in real time in this quality.
