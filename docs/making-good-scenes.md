# Making a scene that people love

For agents. `scene.guide` gives you this page. Read it before you begin a new scene. It says how to work so that a person sees something at once, and what makes the difference between a correct picture and one that they show to somebody.

## 1. Something to see within a minute
A person sits in front of an empty stage and waits. Build a rough version of the **whole** picture first, in one `scene.edit`, only from what is there: the plain shapes, a light, a camera. Do not read code and do not write a generator before that. It takes about a minute and it already answers the hardest questions: what stands where, how large, from which side, in which light.

This turns the empty stage into a small rocket on a hill in the evening. Change the shapes, the places, the light and the words to fit the task:

```json
[
  { "op": "set-scene", "value": { "title": "Ready to leave", "duration": 12 } },
  { "op": "add-node", "value": { "id": "ground", "label": "Dusty ground", "generator": "shape.sphere@1", "params": { "diameter": 1900, "y": -1900, "material": "paint", "color": [0.16, 0.14, 0.15], "roughness": 0.95 } } },
  { "op": "add-node", "value": { "id": "hull", "label": "Hull", "generator": "shape.capsule@1", "params": { "diameter": 90, "height": 260, "y": 40, "material": "lacquer", "color": [0.75, 0.7, 0.62] } } },
  { "op": "add-node", "value": { "id": "nose", "label": "Red nose", "generator": "shape.cone@1", "params": { "bottom": 84, "height": 90, "y": 255, "rounding": 12, "material": "lacquer", "color": [0.5, 0.03, 0.02] } } },
  { "op": "add-node", "value": { "id": "window", "label": "Lit window", "generator": "shape.sphere@1", "params": { "diameter": 34, "y": 185, "z": 34, "material": "glow", "color": [1, 0.62, 0.25], "glow": 6 } } },
  { "op": "add-node", "value": { "id": "fins", "label": "Fins", "generator": "shape.prism@1", "params": { "sides": 3, "star": 0.55, "diameter": 230, "height": 78, "y": -10, "material": "lacquer", "color": [0.5, 0.03, 0.02] } } },
  { "op": "update-node", "node": "light", "value": { "label": "Evening sky", "generator": "surroundings.sky@1", "params": { "sunHeight": 5, "sunDirection": 35, "haze": 0.3, "clouds": 0.3 } } },
  { "op": "add-node", "value": { "id": "view", "label": "Camera", "generator": "camera.framing@1", "params": { "subject": [0, 160, 0], "size": 330, "fill": 0.42, "elevation": 4, "azimuth": -72, "focalLength": 50, "fStop": 4 } } },
  { "op": "set-output", "value": [{ "node": "ground", "output": "scene" }, { "node": "hull", "output": "scene" }, { "node": "nose", "output": "scene" }, { "node": "window", "output": "scene" }, { "node": "fins", "output": "scene" }, { "node": "light", "output": "scene" }] },
  { "op": "set-shots", "value": [{ "id": "main", "label": "Main", "start": 0, "end": 12, "camera": { "node": "view", "output": "camera" } }] },
  { "op": "remove-node", "node": "plinth" },
  { "op": "remove-node", "node": "line" },
  { "op": "remove-node", "node": "camera" }
]
```

Then replace it piece by piece, the most important piece first. Write several small generators instead of one large one, and put each into the scene as soon as it works, so that the picture grows every minute or two. Keep the names of the nodes that you replace. Give a file at most about 150 lines. You can always write the next one.

### Places and materials that are ready
Take these before you write your own. They are tested and good with their standard values.

| For | Take | Good to know |
|---|---|---|
| Everything outdoors, and everything in the air or in space | `surroundings.sky@1` | Sky, sun, clouds, moon and stars, and the whole light of the scene: take the studio light out, add no lamp for the day, and leave the exposure at 0. `sunHeight` alone sets the time: 50 noon, 24 afternoon, 6 golden hour, 0 sunset, −5 dusk, −20 night. `sunDirection` 90 puts the sun behind the subject, for glowing edges and long shadows, −90 behind the camera. Its examples have storm, overcast, two suns and a red planet. |
| Land under the sky: sand, rock, snow, a meadow, paper hills | `surroundings.ground@1` | It brings no light: put `surroundings.sky@1` beside it. Level at y = 0 in the middle, where your thing stands. Sizes are in metres, and `metre` says how many scene units one metre has. For a landscape take a small `metre` and large hills: `metre` 10, `hills` 40, `hillWidth` 160, `flat` 14, `horizon` 2500. |
| The sea, calm to storm, and ships | `surroundings.sea@1`, `surroundings.afloat@1` | Put the sky beside the sea, or the water is grey. A low sun behind the subject draws a path of light. Connect the output `sea` and your ship to `afloat`, and it rides the waves: the scene `buoy-at-sea` shows how. One unit is one centimetre. Storm: `waveHeight` 620, `waveLength` 7000, `chop` 0.8, `foam` 0.9. |
| Waves that hit a rock, a wall or a hull | `surroundings.splash@1` | Put `x` and `z` at the waterline of the side that the waves hit, and connect the output `sea` of the sea: each burst then starts when a high crest arrives. `height` is two to four times the wave height. Take two or three along a long rock. Keep `mist` below 0.5, because much mist looks like smoke. Do not write your own spray before you have tried this one. |
| Air with depth: mist, thick fog, smoke, dust, sunbeams | `surroundings.mist@1` | Stands beside the sky or beside your own lamps. `distance` is how far one can see, `height` where the fog ends. `shafts` makes sunbeams, and they make the picture slower. The quick preview does not show it: look at a rendered picture. |
| Everything under water | `surroundings.underwater@1` | The whole light: rays, the net of light on the ground, the surface above, floating particles. No sky and no mist beside it. Its examples have a lagoon, the open sea, the deep sea and a lake. |
| Still life, food, everyday things, a desk | `surroundings.room@1` | A table by a sunny window. The table top is at y = 0. It brings its own light, so take the studio light out. The camera stands in front, azimuth −40 to −130. Evening: `warmth` 2500, `sunHeight` 17, `sky` 0.4, `bounce` 0.6. |
| A quiet interior, an old house, sun through a window | `surroundings.quiet-room@1` | Look at it straight on: camera at x 0, y 1000, z 5300, level, 50 mm, picture 6 to 5. It brings its own light, so take the studio light out. Switch the furniture off and put your own things into the light: the sun meets the floor 500 to 1500 in front of the window. |
| Parts for a room of your own | `interior.panelled-wall@1`, `interior.curtain@1` | An old wall with a door and a window, and a thin curtain that glows when a light stands behind it. Neither brings a light. |
| A quiet person in a scene | `interior.standing-woman@1` | Seen from behind, up to about 40° from the side: she has no face. `x`, `y`, `z` are the point on the floor where she stands. With `turn` 0 she looks away from a camera at +z, with 90 towards −x. She is 1.66 m tall, and `metre` says how many scene units one metre has. Put her between the camera and a window. `bow` and `look` move her head, `rest` puts her weight on one leg. The scene `quiet-figure` shows how. |
| A product, a machine, jewellery | `lighting.product-studio@1` | The light of the empty stage. Black surroundings, soft boxes. |
| Wood, stone, paper, cloth, ceramic, leaf, wax, water | `material` of every plain shape: oak, walnut, pine, paper, card, linen, cotton, denim, marble, granite, sandstone, slate, concrete, plaster, terracotta, ceramic, leaf, wax, frosted glass, water | Another colour or grain: the node `material.stock@1`, connected to the input `material`. In a generator: `import { stock } from '../surface/stock.ts'`, then `stock.oak({ grain: 'y' })`. |

`generators.list` may show more places than this table. When none fits, write a light of your own, with surroundings that belong to the place.

## 2. One idea
Say to yourself in one sentence what a person will remember. "The beam finds a ship." "The last petal opens and it lights up." Everything in the picture serves that sentence, and what does not serve it goes. A request leaves much open. Fill it with a decision, never with an average.

## 3. The picture
- **Large enough.** A thing as the subject fills 50 to 80 % of the height. Too small is a common mistake. But the subject can also be the light, the space or the silence. Then the things are small and the emptiness is large, on purpose.
- **One thing leads.** Something large near the edge or close to the lens may frame the subject, but it stays darker or calmer than it, and it does not stand there for the whole length.
- **Not in the dead middle,** unless it is symmetrical. Leave room in the direction in which it looks or moves.
- **Depth or stillness, choose one.** Something near and out of focus, the subject and something far give space at once. A view straight at a wall, with a level camera and upright lines, gives calm.
- **Order.** Find the few large lines and masses, and squeeze your eyes shut until only they are left: the picture must still be good. Leave out one thing more than feels right.
- **Lens:** 24 to 35 mm for places and size, 50 mm for a natural view, 85 to 135 mm for objects and jewels. Low cameras make things grand, high ones make them small.
- **Sharpness:** `fStop` 1.4 to 4 for small things, 8 or more for landscapes. The subject itself is sharp.
- **A quiet background.** It is darker or lighter than the outline of the subject, and never a plain grey room, unless the task is about a studio.

## 4. Light
Light decides more than shape. Decide the time and the place first: a grey studio is right only for a product.
- **One main light, from the side or from behind.** Light from the camera makes everything flat. A light behind the subject draws its edge and makes glass, leaves, water and smoke glow.
- **Warm against cool.** A warm key and a cool sky, or the other way round. Neutral light on neutral things looks like a test.
- **Bright places keep their drawing.** A window, a lamp or a glowing body is not a white patch: you still see folds, bars or veins in it. If not, lower that light, not the exposure of the whole picture.
- **Dark things keep an edge.** A black rock, a black dress or a night sea needs a little cool light on its wet or round edges, so that you see its form and where it stands. A black mass with no drawing in it looks unfinished.
- **Dark places are good.** About a third of the picture may be nearly black, but the subject must be readable at a glance.
- **Metal and glass show what stands around them.** Give them large bright shapes and dark gaps to reflect. Clear glass needs something bright behind it, otherwise it turns grey or black. Wings and soap films: `thin`, with `transmission: 1`.
- **Air.** A little mist gives distance and lets light beams be seen: `surroundings.mist@1`, or a `medium` of your own. The number of a medium is the share of light lost per scene unit, so 0.0005 is a haze over 1000 units.
- **Curtains, leaves, petals, paper and lampshades glow** when the light stands behind them. Give their material `translucency` (begin with 0.5), and for open weave a little `openness`, and model them as one surface without thickness. Then the sun draws the window and the folds on the cloth by itself. Do not paint light into a finish: it stands still when the sun moves and ends in hard edges.
- **Lamps in the picture** need both: a body that glows, and an area light in the same place that lights the things around it.
- **Tones before colours.** Imagine the picture in grey. It needs three or four clear steps, most of it in one of them, and a small place that is the brightest. The eye goes there, so put the idea there. No large area is pure white or pure black.
- **Shadows have colour,** from the sky or from the walls near by. Greys lean to warm or cool. A dead grey looks like a computer.
- **Soft edges.** The edge of a shadow gets softer with its distance. Not everything is equally sharp and equally clear.
- Set the exposure with `set-grade`, bloom 0.05 to 0.15 for things that glow, and not more.

### Numbers for a quiet picture
For silence, old rooms, winter, portraits of light. They were measured in the finished picture of `surroundings.quiet-room@1`, in linear light, where white is 1. They are no rule for a fair or an explosion.
- The brightest places are near 0.8, the lit wall 0.2, the floor 0.08, the darkest 0.01. Only 4 to 9 % of the picture is brighter than 0.6, and about 12 % is darker than 0.05.
- A curtain in the sun is about twice as bright as the wall, a patch of sun 4 to 6 times as bright as the floor around it.
- Two thirds to three quarters of the picture are quiet, with no clear edge in them.
- Greys have about 10 % saturation, never 0. About 3 % of the picture has a strong colour, and it is one colour.
- **Do not fill the room evenly, that makes it flat.** Take a weak cool light for the whole room, and one warm, soft, low light in front of the window, which stands for the sunny floor.
- A sun 1.7° wide and 50° high, exposure 0.3, contrast 1.18, vignette 0.12, 50 mm, a level camera.

### Like an oil painting
Only for a still picture or a camera that holds still: `paint: 1` in the grade. It is off by default. `brush` from 0.3 to 3 is the size of the strokes, and 1 suits a room. If the strokes are too strong, take a lower `paint`. Light, tones and composition come first, because the brush does not repair them.

## 5. Things
- **Nothing in the world is one colour and one roughness.** The ready materials vary both. For your own, a finish in WGSL that varies them by a few per cent does more than more triangles. Edges are round: give each a small radius.
- Colours are linear light. Snow is 0.85, paper 0.7, skin about 0.45, grass 0.08, asphalt 0.04. Nothing is 0 or 1. Pick three colours that belong together, most of them quiet, and one small accent. Strong colour everywhere looks cheap.
- **Three sizes of detail:** a clear outline, parts, and fine texture. An outline that says at once what it is comes first.
- **Nothing is spaced evenly.** Equal folds, ribs, dots, planks or windows are what gives a computer away, and strict judges name it first. Let the distance, the length, the thickness and the angle of each differ by 20 to 40 %, leave some out, let some touch. Only machines and buildings may be regular, and even they have small faults. Take the helpers, they are uneven by themselves: `import { individuals, crowd, unevenWgsl } from '../nature.ts'`. `individuals(context.random, 24)` gives 24 things in a row or a ring, each with its place, width, size, stretch, tilt, turn, phase, age and build. `crowd(context.random, 90, { box: [w, h, d], near })` places a swarm, a wood or stones in groups with empty places between them. `unevenWgsl('id')` does it for folds, ribs and planks in a shader.
- Many similar things are individuals: not only size, turn, colour and phase differ, but also the proportions and the state, such as young and old, open and closed, whole and torn. Three or four different builds are enough for a swarm. `individuals` gives you `build`, `age` and `stretch` for that.
- **Dust, snow, sparks:** far smaller and fewer than you think. Dust in a room is visible only where the sun meets it. A point that is brighter than the window looks like snow.
- **Weight of materials:** smoke hangs and curls, water falls. Spray is heavy sheets that tear into drops and come down again, with only a thin mist that the wind takes. Snow, sand and cloth have their own weight too.
- Things stand on something, hang on something or fly. Let them sink in a little where they touch, so that no gap shows.

## 6. Movement
- Something lives from the first second. In a quiet picture that may be only dust in the light, a curtain, or the patch of sun as it creeps over the floor. A constant turn on a plate is the last choice.
- **Weight:** large things are slow, small ones quick. Start and stop softly. Parts of one thing follow each other by a tenth of a second or more instead of moving together.
- **Purpose:** prepare, happen, come to rest. One moment is the highest point.
- **Loop:** whole turns and whole waves within `context.duration`. Compare the pictures at 0 and at the end.
- The camera moves slowly and in one direction, 5 to 15° or a gentle push. It never passes through anything: ask `camera.inspect`.

## 7. Look at it like a stranger
Render, and look at the picture before you read your own code. The film strip has the light of the picture. Only the quick preview has simple light: a closed room is pale and blue there. A look without `out` has 8 seconds for drawing. When its `note` says that it became smaller or got fewer samples, use it for shape, light and composition only, and set `within: 30` before you judge fine detail or noise. Ask in this order:
1. Would a person who does not know the task say what this is?
2. What is the first thing that the eye finds? Is it the idea?
3. Is anything floating, cut through, empty, flickering, black or burnt out? Look closely at one place where parts touch.
4. Is it still good at other times? `render.sheet` with five times over the whole length, and two pictures a tenth of a second apart.
5. Is it still good from near? `render.frame` with `close: { x, y, part: 0.25 }` draws a quarter of the picture as large as the whole one, seen by the same camera. Look so at each new thing as soon as it stands in the scene, and at the end at the subject and at what is nearest to the camera. Does water look wet and heavy, cloth soft, stone hard? Most scenes lose here, and what you see there you must also repair.
   Look at the edges of the picture too: things that pass through each other, a lamp that shows, a surface that ends too early.
6. Would somebody look at it for a minute? What can go, so that the rest gets stronger?
7. What gives it away as made by a computer? Look for equal distances, equal copies, straight edges and clean surfaces.
8. What is the weakest thing in it? Improve that, and look again. Do this at least twice. The first version that works is never the good one.

Then show it. Say honestly what is not as good as you wanted.
