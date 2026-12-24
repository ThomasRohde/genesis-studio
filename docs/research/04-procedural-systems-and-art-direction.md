# 04 Procedural systems and art direction

Evidence tags: **[V]** page read, 2026-12-24. **[S]** search excerpt only. **[C]** computed by a script for this document. **[U]** not verified: general knowledge or an art-direction choice. A number in a tag points to Sources. Untagged recommendations are design proposals. Units: mm, radians, z up, front is -y.

# Part A: Systems lessons

## A1. What to take, and how to change it

**1. Fields are functions; geometry is data (Blender).** A field is evaluated in the context of the node that consumes it, so one field gives different values on different geometry. Capture Attribute stores the result as an anonymous attribute [S1].
*Genesis:* `Field<T>` is a pure, typed expression graph over a declared context (`position`, `normal`, `index`, `id`, `uv`, `time`). It compiles to a CPU closure and to a WGSL function. The sink chooses domain and backend. `capture(geo, domain, field)` returns new geometry and a typed handle, never a string name.
*Avoid:* unnoticed re-evaluation after deformation; show each evaluation's context.

**2. Attributes have domains (Houdini).** There are four classes: detail, primitive, point, vertex. On a name collision the more specific wins [V2].
*Genesis:* domains are `detail | primitive | point | corner | instance`, in a typed schema (`Geometry<{point: {pscale: f32}}>`). `promote(attr, from, to, reducer)` is explicit.
*Avoid:* stringly typed attributes and silent shadowing. A collision is an error.

**3. Pull needs a request and a reason (TouchDesigner).** A dirty node waits until something asks for its output; a request does not cook a clean node; time dependence is a reason every frame [V3].
*Genesis:* the viewport, exporter or test pulls. The reason test is a content hash, not a dirty flag:
`key = H(id@version, canonicalParams, inputHashes, seedPath, time if declared, backend, precision)`.
*Avoid:* time leaking downstream. A generator must declare `timeDependent` to receive `time`. Split static topology from animated transforms, so a frame changes instance matrices and never rebuilds a gear.

**4. A few data families, explicit converters (TouchDesigner).** Wires join one family; conversion operators cross families [V4].
*Genesis:* a closed set: `Field, Geometry, Instances, Image, Curve, Material, Light, Camera, SimState, Scene`. Converters are ordinary generators, so GPU readbacks are visible.

**5. Compile chains (Houdini compile blocks).** A block runs as one unit, threads its iterations, keeps OpenCL data on the GPU and works in place. In return it bans external path references and per-component expressions [V5].
*Genesis:* purity is the entry condition everywhere, so any field chain can fuse into one compute pass. In-place writes are allowed when the reference count is one.
*Avoid:* a "fast mode" with different semantics.

**6. Variation is a graph (PDG).** A Wedge node makes one work item per variation; stacked wedges multiply; the documented example renders variants to a mosaic for comparison [V6]. Work items distinguish missing, new and stale outputs [S7].
*Genesis:* `wedge(generator, axes) -> WorkItem[] -> render -> metrics -> contact sheet`. This is the agents' main search tool. Each tile records its key, so it is reproducible.

**7. Versions live side by side (HDA).** Assets use `namespace::name::version`. Old instances keep their version; an ambiguous name resolves to the highest [V8].
*Genesis:* `genesis.mech/involute-gear@2.1.0`. Scenes store exact versions and a source hash. Published versions are immutable. `migrate(paramsV1) -> paramsV2` is explicit and tested.
*Avoid:* "latest wins" in a saved scene.

**8. Scope controls writes (Niagara).** System, Emitter and Particle modules each write their own namespace and read outward. Simulation stages can iterate over grid cells instead of particles [S9]. Data interfaces give modules access to external data [V10].
*Genesis:* kernels declare `reads`, `writes` and `iterates`. The compiler derives bindings, barriers and hazard errors. Resources arrive as typed interfaces (`MeshSampler`, `Grid2D`).
*Avoid:* order-dependent stacks that accumulate invisibly.

**9. Simulation is an explicit loop with declared state (Blender).** State passes between frames; anonymous attributes survive only if stored in it; playback is cached [S11].
*Genesis:* `sim({init, step, fixedDt, checkpointEvery})`. Prefer closed form `f(t)`: it gives random access, exact loops and trivial motion blur. Otherwise seeking replays from a checkpoint.

**10. Instances stay instances [U].** `Instances = {prototype, transforms, attributes}` maps directly to BLAS and TLAS. `realize()` is explicit and reports its triangle cost.

**11. Immediacy (Shadertoy).** One function, a time uniform and self-reading buffers [S12] give a huge creative range.
*Genesis:* keep a hot-reloading, single-file path from field to pixels.
*Avoid:* magic globals, copy-paste reuse, and feedback whose result depends on frame rate.

**12. Contexts separate concerns (SOP, DOP, LOP) [U].** Geometry, dynamics and layout evaluate differently. Express this in types, not separate editors.

## A2. Contract sketch

```ts
defineGenerator({
  id: "genesis.mech/involute-gear", version: "1.0.0",
  params: schema({ teeth: int(48,{min:6}), module: length(1.5), bevel: length(0.4) }),
  inputs: {}, outputs: { gear: Geometry },
  timeDependent: false, backends: ["cpu"],
  build(ctx, params, inputs) { /* pure; ctx.rng("nick"), never Math.random */ }
});
```

- **Time:** `{tick: int, ticksPerLoop: int, shutter: f32}`. Phase is `tick / ticksPerLoop`, never accumulated floats.
- **Seeds:** `hash(sceneSeed, instancePath, streamName, elementId)`, counter-based integers. Stable ids stop one insertion reshuffling the rest.
- **CPU/GPU parity:** integer hashes can match exactly; floating-point functions will not reliably do so [U]. Test fields to a tolerance. Decide topology on one backend only.
- **Errors are data:** generator path, parameter, domain, expected type.

# Part B: Perpetual Machine

## B1. Challenge to the starting concept

| Weakness | Decision |
|---|---|
| Perfect symmetry reads as a static mandala | Break it three times: one ruby ball among 11 steel; one cantilevered balance cock; one 30° cutaway window |
| Discrete tappets make a ball bump | Shape the cam trough as the conjugate of the ball (B4) |
| Polished spheres show no rotation | Inlay a thin gold great circle containing the spin axis |
| The cause is hidden under the deck | The window exposes cam, rollers and tappet legs |
| One tempo is dull | Four tempi: 24, 8, 2 and 2/3 s |
| Detail everywhere | A bare dark annulus separates centre from wave |

References: MB&F's balance suspended above the dial [S13]; Van Cleef & Arpels' Planétarium automaton, about 50 x 66.5 cm [S14]; Reuben Margolin's cam-driven 804-sphere wave [S15].

**Honesty note:** the balance is a free resonator. It does not gate the train; do not call it an escapement.

## B2. Composition and anatomy

Diameter 360, height 82. Silhouette: central spire, valley, crown carrying the balls, then a wave dying into a still bezel.

| Layer | Radius | z | Content |
|---|---|---|---|
| Base | 0-180 | 0-8 | Graphite plate, 24 pillars at r 170 |
| Cam | 108-164 | track 18-28 | Bronze, 12 lobes; rollers ride 30 below tappet tops |
| Carrier | 0-64 | 34-38 | Drum passes inside the ring gear down to the cam |
| Deck | 82-172 | 40-46 | Fixed; carries the ring gear; quiet zone r 84-108 |
| Epicyclic | 0-80 | 48-53 | Sun, 6 planets, fixed ring |
| Balance | 0-24 | 66-70 | Two-arm wheel, 11-turn hairspring |
| Cock | from r 95 to 0 | 74-82 | Single arm, azimuth 60°, black polished |
| Tappets | 112-128 | trough top 52 | 144 wedge blades, 0.3 gap, ruby rollers |
| Balls | centre 120 | centre 62 | 12, radius 10 |
| Pin crown | 136-160 | from about 50 | 5 rows of 288, diameter 2.2; 1320 after the window |

The window spans 30° centred on azimuth -90°. It removes deck and pins from r 132 outward; all tappets remain. A clear sapphire hoop (r 105-107, z 46-66) guards the balls and supplies the glass; add it last, because it costs bounces.

**Gears**, module 1.5, 20° involute: sun 48, planets 24, ring 96.
- 96 = 48 + 2 x 24. Assembly: (48 + 96) / 6 = 24, an integer; the divisibility rule is sourced [S16].
- Ring fixed, turns per loop: carrier and cam **+1**, sun **+3**, planets **-3** absolute [C].
- Planet k: azimuth `φk = θc + kπ/3`, orientation `-3φk`. At t = 0 a planet tooth points along +x, with a ring space and a sun space centred on +x.
- Backlash 0.04, with tip and root fillets.

## B3. Loop and rhythm

T = 24 s. `θc = 2πt/T`.

| Motion | Period |
|---|---|
| Cam, carrier, orbit of the ruby ball | 24 s |
| Sun; planets (reversed) | 8 s |
| Tappet stroke; ball roll | 2 s |
| Balance, `β = 270° sin(2π·36t/T)` | 2/3 s |

With twelve identical balls the machine repeats every **T/6 = 4 s**: 96 frames at 24 fps, for cheap tests. This needs six-fold symmetry on moving parts, so put random variation only on fixed ones. The ruby ball requires the full 24 s.

The machine never eases; only the camera does. Balance blur at centre crossing is about 53° with a 180° shutter. Evaluate angles at each ray's time; never interpolate matrices linearly.

## B4. Kinematics

R = 120, r = 10, m = 12 lobes, N = 144. Wavelength `λ = 2πR/m = 2πr = 62.832`. **The ball rolls out exactly one circumference per lobe.**

Tappet tops are saddles: convex along travel (ρ = 6), concave across (ρx = 14), which retains the ball radially:
`top(x,w) = h - (ρ - √(ρ²-x²)) + (ρx - √(ρx²-w²))`.

**Cam profile.** Let q = r + ρ = 16, H = 10, tappet pitch p = 2πR/N = 5.236, uc = 1.02p = 5.3407, L = λ/2 - uc = 26.0752. With `a = |u|` wrapped to [0, λ/2]:

- a ≤ uc: `Y = q - √(q² - a²)`
- a > uc: `s = (a-uc)/L`, `Y = 0.91766 + 9.23333s + 25.36647s² - 50.18388s³ + 32.74672s⁴ - 8.08030s⁵`

The join is C2 and the crest slope is zero. Solve the coefficients in code at full precision [C].

**Tappet i:** `θi = 2πi/N`, `hi = h0 + Y(R(θi - θc))`, h0 = 52.

**Ball j:** `θj = θc + 2πj/12`, centre `(R cosθj, R sinθj, h0 + r)`. Its height is constant because the trough arc is concentric with the ball.

**Rolling:** `Q = Rz(θj) · Rx(ψj)`, `ψj = -(R/r)θj = -12θj`; local x is radial. Contact velocity at the bottom is `Rθ̇ + rψ̇ = 0`. Speed is 31.4 mm/s, one ball turn per 2 s.

**Checks [C]:**
- Always at least two tappets touch; residual gap or overlap is under 3 µm (from ring curvature).
- Maximum profile slope is 28.9°, inside the usual 30° limit for translating followers [S17].
- Slip is exactly zero only at the lowest point. A contact at angle α slips by `v(sec α - 1)`: 1.4% at 9.4°, 5.8% at 19.1°. This is not visible.

**Cam surface:** offset the pitch curve by roller radius 4 along its normal: `(u,Y) - 4(-Y',1)/√(1+Y'²)`. Minimum convex radius is 29, so there is no undercut [C].

**Pin row k = 1..5:** radius `136 + 6(k-1)`, `z = h0 - k + gk·Y(R(θ-θc) - 0.07kλ)`, `gk = cos²(πk/12)`. Each row rides its own cam track. The lag makes a spiral; the gain falls to 0.07 at the bezel.

**Hairspring:** `angle(s) = 2π·11s + β(1-s)`, s = 0 at the collet.

## B5. Materials

Linear Rec.709 F0. Values marked * are from physicallybased.info [V18]. That page did not label its colour space; Filament's sRGB table [V19], linearised, agrees closely for iron and brass, so I read it as linear [C]. Use an F82-tint metal model [S20]. Roughness is perceptual (α = roughness²) and is an art choice [U].

| Material | F0 | Roughness | Use |
|---|---|---|---|
| Polished steel | .669 .639 .598* | .04 | Balls |
| Satin steel | same | .22 x .08 anisotropic | Tappets, pins |
| Black-polished steel | same | .02 | Cock |
| Gilt brass | .910 .778 .423* | .18 | Gears |
| Bronze (brass-copper mix) | .92 .70 .47 [U] | .25 | Cam |
| Gold | 1.0 .773 .307* (red clamped from 1.059) | .10 | Ball inlay, balance |
| Rhodium-like plate (platinum) | .765 .730 .676* | .16 | Bridges |
| Blued steel | about .004 .07 .23 | .06 | Screws, hairspring |
| Ruby | IOR 1.77 | .02 | Jewels, one ball |
| Graphite deck | dielectric .04, albedo .02 | .40 | Deck, floor |

Blued steel comes from an approximate thin-film calculation (about 55 nm oxide, assumed optical constants) [C, inputs U]. Tempering charts put blue near 290°C [S21]. Ruby absorption per mm, starting point: (.11, 1.96, 1.41); divide by 8 for the ball, or it renders black [U].

Colour budget: 70% cool grey, 25% warm metal, under 5% ruby and blue combined.

## B6. Finishing, procedurally

Main rule: **encode sub-pixel scratches as anisotropic roughness with a tangent field, not as a noisy normal map.** Dimensions below are choices [U]; processes are sourced [V22] unless marked.

- **Perlage** (overlapping circles from a rotating peg): lattice of discs, diameter 3, spacing 1.8. The highest-index disc covering the point wins. Tangent is circumferential to that disc. Jitter centres 2%. Use on the deck's quiet zone.
- **Geneva stripes:** 4 mm bands, aligned across parts. Each has a shallow curved-arc tangent and 1.5° normal tilt that resets at the edge. Use on bridges.
- **Anglage** (typically a polished 45° bevel of uniform width): real geometry, 0.4 wide, roughness .03, 0.05 edge rounding. Never a shader trick.
- **Black polish** (flat; appears black, grey or white by angle): truly planar, roughness .02, reflecting a black card.
- **Snailing** (spirals from the centre [S23]): tangent = circumferential rotated by 12°. Use on the sun wheel.
- **Blued screws:** slotted, bevelled, polished heads with a countersink; seeded slot angles.
- **Jewels:** ruby torus with an oil-sink dish, in a polished gold chaton.
- **Wear:** 1-2% low-frequency roughness variation, sparse dust on the floor only.

## B7. Lighting

Watch photographers grade light through acrylic and add small black flags [V24]. Emulate this with emissive cards. Positions in metres; radiance relative to key.

| Light | Position | Size | Radiance | Temperature |
|---|---|---|---|---|
| Key, behind and above | (0, .69, .58) | .9 x .6 | 1.0 centre to .15 edge | 5000 K |
| Left strip | (-.8, -.1, .35) | .08 x .9 | 2.5 | 6500 K |
| Right rear kicker | (.55, .45, .12) | .12 x .12 | 5 | 3200 K |
| Overhead fill | (0, -.1, 1.0) | .5 x .5 | .35 | 5600 K |
| Surround | dome | - | .01 | neutral |

With uniform cards, irradiance facing each is about 1 : .35 : .21 : .13 [C]; the gradient lowers the key's share. Aim all cards at the centre. Add two black cards: .3 x .6 at (.6, -.3, .3), and .2 x .2 above the cock, moved until its face goes black. The key sits behind so that horizontal metal reflects it to a camera at 28° elevation. White-balance at 5000 K.

## B8. Shots (36 x 24 sensor)

| Shot | Lens | Distance | Depth of field [C] | Move |
|---|---|---|---|---|
| A Hero | 85 mm f/11 | 1.22 m | 126 mm | Elevation 28°, azimuth `-90° + 12° sin(2πt/T)`; focus on the front ball path |
| B Cradle | 100 mm f/11 | 0.41 m | 8 mm | Elevation 12°, **co-rotates with the cam**: the ball turns in place while tappets stream past |
| C Heart | 100 mm f/5.6 | 0.57 m | 9 mm | Elevation 60°, fixed, focus on the balance rim |

B is the signature shot: it explains the machine. Depth of field uses a 0.03 mm circle of confusion. Use a nine-blade aperture. All moves loop.

## B9. What would make it look cheap

1. Razor edges without bevels.
2. Uniform roughness, or every part mirror-polished.
3. Uniform white environment, or no dark areas for metal to reflect.
4. Grey metal with diffuse colour.
5. Visible facets on balls: use analytic spheres.
6. Teeth that intersect, float or have no backlash.
7. Balls that slide, hover or penetrate.
8. Parts without support: every part needs a pivot, screw or bridge.
9. Noise bump posing as brushing.
10. Orange-and-teal grading, heavy bloom, lens flare.
11. A mirror-black floor.
12. Toy-like, too shallow depth of field.
13. Eased or stuttering machine motion.
14. Fireflies, or denoiser smearing on brushed metal.

**Build order:** cam, tappets and balls with shot B; gears; lighting; finishes; pins; balance; hoop.

# Sources

1. https://docs.blender.org/manual/en/dev/modeling/geometry_nodes/fields.html
2. https://www.sidefx.com/docs/houdini/model/attributes.html
3. https://docs.derivative.ca/Cook
4. https://docs.derivative.ca/Operator
5. https://www.sidefx.com/docs/houdini/model/compile.html
6. https://www.sidefx.com/docs/houdini/tops/wedge.html
7. https://www.sidefx.com/docs/houdini/tops/pdg/workItemCacheState.html
8. https://www.sidefx.com/docs/houdini/assets/namespaces.html
9. https://dev.epicgames.com/documentation/en-us/unreal-engine/key-concepts-in-niagara-effects-for-unreal-engine
10. https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-niagara-effects-for-unreal-engine
11. https://docs.blender.org/manual/en/latest/modeling/geometry_nodes/simulation/simulation_zone.html
12. https://gamedev.net/shaderlab/44-feedback-paint-trails/ (third party; Shadertoy's own page refused access)
13. https://www.mbandf.com/en/machines/legacy-machines/lm101
14. https://www.vancleefarpels.com/en/watches/extraordinary-objects/planetarium-automaton.html
15. https://hackaday.com/2014/08/30/purely-mechanical-display-uses-804-balls-to-create-a-kinetic-display
16. https://woodgears.ca/gear/planetary.html
17. https://www.engineering.iastate.edu/~gkstarns/me325/cam_terms.pdf
18. https://physicallybased.info/
19. https://google.github.io/filament/notes/material_properties.html
20. https://arxiv.org/html/2512.23696v1
21. https://www.westyorkssteel.com/technical-information/steel-heat-treatment/tempering-temperatures/
22. https://monochrome-watches.com/a-technical-perspective-all-you-want-to-know-about-finishing-in-haute-horlogerie
23. https://www.mrporter.com/en-us/journal/watches/luxury-watch-movement-hand-finishing-techniques-1439396
24. https://broncolor.swiss/news/the-ultimate-guide-to-photograph-luxury-watches
