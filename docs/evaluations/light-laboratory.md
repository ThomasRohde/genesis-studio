# The Light Laboratory: evaluations

Each round has a new critic, a separate agent that sees only pictures, never the code or earlier scores. Scores run from 1 to 10. The critics saw frames at a quarter to 40 % of the final sample count.

| Criterion | Weight | Round 1 (eight stills, a sheet of 40 moments) | Round 2 (nine stills, a sheet of 40 moments) | Round 3 (nine stills, a sheet of 40 moments) |
|---|---|---|---|---|
| Composition | 15 | 6 | 6 | 6 |
| Lighting and materials | 15 | 6 | 7 | 7 |
| Motion | 15 | 5, uncertain | 6, uncertain | 5, uncertain |
| Geometric richness | 10 | 6 | 6 | 5 |
| Originality | 10 | 6 | 6 | 6 |
| Emergent or computational complexity | 10 | 6 | 7 | 5 |
| Technical execution | 10 | 6 | 6 | 7 |
| Performance | 10 | not judged | not judged | not judged |
| Emotional impact | 5 | 5 | 6 | 5 |

The weighted average without performance is 5.8 in round 1, 6.3 in round 2 and 5.8 in round 3. The fourth version, made after round 3, has not been judged. The critics differ in strictness, so small steps say little.

## Round 1: findings and what was done

The critic judged the first version (4b314e9).

| Finding | Action |
|---|---|
| No climax, the light weakens towards the end | The timetable starts 0.9 s earlier, so the last pulse reaches the crystal at 19.3 s. The last shot goes from the whole table down to the crystal, and that pulse is almost four times as bright |
| Spectra collapse into red, green and blue stripes | Colours outside the range of the screen are now partly mixed with white. Before, everything from 500 to 545 nm was the same green |
| A grey streak in the green | It was the mirror image of the white second beam in the glossy table. The table is less glossy now |
| The mirrors are hidden behind the beams | The camera looks along the row from the side where no beam passes |
| Crystal and caustics three times from the same angle | The middle one is now seen from above |
| Beams look like solid tubes | Softer edges, and finer wisps in the haze that drift |
| The prism looks like cardboard, and a second white beam leaves it | One lamp is dimmer. The second beam is the reflection of the first face, which is right for this glass. A beam trap now catches it |
| Comb-like ridges in the arcs | They are real, one for each mirror. There are now 48 mirrors instead of 36, which makes them finer |
| Stripes above the mirrors | Light that passed between the mirrors. A dark backing now stops it |
| A pink beam stops in mid-air | None. It is the pulse that the soap film reflects, on its way |
| The soap film looks printed, its ring glows | A larger lamp fills it, finer eddies, a dark ring |
| Dull crystal, flat grey disc | Stronger lamps on the crystal, a darker disc, more light in the beam |
| Empty surroundings, milky blacks | Instrument racks with small lamps, out of focus. Less ambient light, more contrast |

## Round 2: findings and what was done

The critic judged the second version (e002951).

| Finding | Action |
|---|---|
| Nobody sees that the mirrors move, and why | A new shot from above shows the row and the rays that leave it, while the mirrors swing. They turn up to 13° instead of 9° |
| The shot along the mirrors is dark and half empty | Replaced by that shot, with a stronger edge light |
| The soap film is full of speckle | It sends back about 3 % of the light, and paths followed that part just as rarely. They now follow it in at least 40 % of the cases, with the right weight |
| The coloured discs in the background look pasted on | Fewer, smaller, and in rows of one colour, as on an instrument |
| Crystal and arcs are shown too often before the end | The middle shot now looks into the crystal. The one from above shows only loose flecks, and ends before the full pattern forms |
| Comb stripes in the arcs | The beam now spreads by 0.1° |
| Highlights are flat white | Darker screen, less bloom, a less extreme last pulse |
| The beam in the prism begins with a blunt end | None. Only the air holds haze, so the beam becomes visible where it leaves the glass |
| The fan passes the crystal at 16.5 s | None. The mirrors really send most of it past the crystal while they swing |
| Single bright points | None yet. They are light in the threads of the holes and on the stems |
| Hard cut at the loop | None. The burst at the end and the quiet start are meant as a cut |

## Round 3: findings and what was done

The critic judged the third version (127e6ca), and found the largest gains in structure and exposure, not in more effects.

| Finding | Action |
|---|---|
| The climax is spent early | The first shot now ends at the mirrors. The pattern on the disc appears only in the last shot, larger than before |
| Weak opening: a blurred cylinder, a prism like a grey box | A new angle leaves the beam trap out of the frame. Two narrow lamps behind the prism draw its edges, and the mirrors move little until the first pulse has passed |
| Shafts and arcs do not match | None. Both come from the same photons. A shaft is as bright as its light is concentrated, and most facets spread theirs |
| The middle of the film is dark and flat | About twice the light while the rays fan out, a darker disc. The shot of loose flecks is gone |
| The crystal does not come alive | It turns twice as fast, has stronger lamps, and its top is in the frame |
| Static stretches | The last shot starts to move at once, and its orbit goes on until the end |
| Unexplained lamps in the background | Removed. The critic of round 2 disliked them too |
| The screen cuts off one order | A wider screen |
| Colours fall into bands | More of the colour that lies outside the range of the screen is mixed with white |
| Speckle around the arcs | None. It clears with more samples |
| The prism bends light by almost 90° | None. Heavy flint with an apex of 57° bends green light by about 76° |
| Hard cut at the loop | None, see round 2 |

## Motion, from a draft film

All 480 frames of the fourth version were rendered at 640 × 360 with 16 samples. The author measured the change from frame to frame and looked at single frames, so this is not an independent judgement.

- The camera almost stopped from 17.5 to 19.2 s. The orbit of the last shot is now even until 20 s. This change came after the draft, and was checked with nine stills, then four more after a small jolt at 19.4 s was removed, and with `camera.inspect`, which reports no jolts.
- Two pans follow the light and are fast: 1.59 frame widths per second at 1.7 s, and 1.34 at 5.9 s. `camera.inspect` warns that this can judder at 24 frames per second. It was left as it is, and must be watched in the final film.
