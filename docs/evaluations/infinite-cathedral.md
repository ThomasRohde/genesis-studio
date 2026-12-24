# Infinite Cathedral: evaluations

Each round had a new critic, a separate agent that saw only pictures, never the code or earlier scores. Scores run from 1 to 10. The critics saw frames at about half of the final sample count.

| Criterion | Weight | Round 1 (eight stills) | Round 2 (eight stills, sheets of a draft film) | Round 3 (eight stills, sheets of a draft film) |
|---|---|---|---|---|
| Composition | 15 | 6 | 6.5 | 7 |
| Lighting and materials | 15 | 6 | 6 | 6.5 |
| Motion | 15 | 5, very uncertain | 5.5 | 6, uncertain |
| Geometric richness | 10 | 7 | 7 | 7.5 |
| Originality | 10 | 6 | 5.5 | 6.5 |
| Emergent or computational complexity | 10 | 6 | 5.5 | 6.5 |
| Technical execution | 10 | 5 | 6 | 7 |
| Performance | 10 | not judged | not judged | not judged |
| Emotional impact | 5 | 6 | 6 | 6 |

The average without performance is 5.8 in round 1, 6.0 in round 2 and 6.6 in round 3. The critics differ in strictness, so small steps say little. Round 3 judged the third version with two changes that were not committed yet: no flare at 1 s and an uneven pace.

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

No critic has scored the picture after round 3 yet.

## Does the loop close?

The end of the film is the start at a third of the size. `camera.offset` = 1 at 0 s gives the last pose. At 480 × 270 with 100 samples it differs from the first by 32.5 dB. Two moments 0.05 s apart differed by 26.9 dB in the second version. What remains is mostly noise.
