import type { Affine, Vec3 } from './math.ts';
import { multiplyAffine } from './math.ts';

/**
 * Values that travel along graph edges. They are backend-neutral: the raster preview, the path tracer and any
 * future backend read the same values. Anything that moves is a pure function of time, so a backend may sample
 * it at any instant and in any order. That is what makes motion blur, scrubbing and frame-parallel export exact.
 */

/** Triangle mesh in object space. `key` identifies the content, so backends upload and build a BVH once per key. */
export interface MeshData {
  readonly kind: 'mesh';
  readonly key: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  /** Places on the images of the material, two numbers for each point. v counts downwards, and both go from 0 to 1 across an image. */
  readonly uvs?: Float32Array;
}
/**
 * A model that a person brought into the project from a file. It stands on y = 0, its middle is at x = z = 0, and its longest
 * side is 1. `absorption` of its materials therefore counts per length of the model.
 */
export interface ImportedModel {
  /** Name and content, such as `teapot-3fa9c1d2e4b5`. */
  readonly id: string;
  readonly title: string;
  readonly min: Vec3;
  readonly max: Vec3;
  /** One for each material of the file. */
  readonly parts: readonly { readonly name: string; readonly mesh: MeshData; readonly material: Material }[];
}
/** Exact unit sphere at the origin. Backends must not visibly facet it. */
export interface SphereShape { readonly kind: 'sphere' }
/**
 * Implicit surface, ray marched in object space. The WGSL must define `fn <id>(p: vec3f, a: vec4f, b: vec4f) -> f32`,
 * a signed distance or a lower bound of it, negative inside. Helper functions carry an `<id>_` prefix.
 */
export interface ImplicitShape {
  readonly kind: 'implicit';
  readonly program: SurfaceProgram;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly a?: readonly [number, number, number, number];
  readonly b?: readonly [number, number, number, number];
  /** Fraction of the estimated distance to advance. Lower it when the estimate overshoots. */
  readonly relaxation?: number;
  readonly maxSteps?: number;
  /**
   * Thinnest wall that matters, in object units. A ray that leaves a surface skips four times this distance, so thinner
   * walls leak light. Default: 0.00003 of the diagonal of the box, which is coarse for a large box with fine detail.
   * Smaller values cost more steps. Below 0.000006 of the distance to the origin 32-bit floats give out, and that bound is used.
   */
  readonly detail?: number;
  /** Takes the place of `b` for shadows and reflected light while a scene plays, where less detail is not missed. Pictures at rest and films never use it. */
  readonly quick?: readonly [number, number, number, number];
}
/**
 * Geometry that lives in GPU buffers and brings its own ray intersection: particle clouds, density grids, strands.
 * The generator owns the buffers and a simulation updates them in place, so nothing travels through the CPU.
 *
 * The backend declares every entry of `storage` as `var<storage, read> <id>_<name>: array<type>`, and provides
 * `TracedHit { t: f32, prim: u32 }`, `TracedPoint { n: vec3f, data: vec4f }` and `INF`. The WGSL must define
 *   fn <id>(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit
 *   fn <id>_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint
 * Rays are in object space with `d` not normalised. A miss returns t = INF. `time` is the instant of the sample in
 * seconds. `_at` runs once, for the hit that won, and its `data` reaches the finish as `Surface.data`. Every loop
 * needs a step cap. Buffer names belong to the program id, so two shapes in one scene need two ids.
 */
export interface TracedShape {
  readonly kind: 'traced';
  readonly program: SurfaceProgram;
  /** Object-space box that holds the shape at all times. */
  readonly min: Vec3;
  readonly max: Vec3;
  /** Read-only for the backend. `type` is the WGSL element type and may name a struct that the program declares. */
  readonly storage: readonly { readonly name: string; readonly type: string; readonly buffer: GPUBuffer }[];
  /** Rays meet it by chance, as in a cloud, so what lies behind shows through. Its material must be `unlit`. A moving picture then smooths it apart from the surfaces behind it. */
  readonly volume?: boolean;
  /**
   * The program also has `fn <id>_moved(prim: u32, p: vec3f, time: f32, dt: f32, a: vec4f, b: vec4f) -> vec3f`: how far the point `p` of
   * what the ray met has come in the last `dt` seconds. Without it a moving picture takes the shape as still, and fast parts get noisy.
   */
  readonly moves?: boolean;
  readonly a?: readonly [number, number, number, number];
  readonly b?: readonly [number, number, number, number];
}
export type Shape = MeshData | SphereShape | ImplicitShape | TracedShape;

/**
 * A surface program is the shared material language of every backend. The WGSL must define
 * `fn <id>(s: ptr<function, Surface>, a: vec4f, b: vec4f)`, and may only touch the `Surface` struct
 * (see SURFACE_WGSL) and functions it defines itself with an `<id>_` prefix.
 */
export interface SurfaceProgram {
  readonly id: string;
  readonly wgsl: string;
}

/** An image from a model that a person brought in. It stays packed as it was in the file, and the renderers unpack it on the graphics card. */
export interface MapImage {
  /** Name of the content. Two images with one key are the same. */
  readonly key: string;
  readonly type: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** Size at which it is shown. The picture in the bytes may be larger. */
  readonly width: number;
  readonly height: number;
}
export type MapWrap = 'repeat' | 'mirror' | 'clamp';
export interface TextureMap {
  readonly image: MapImage;
  /** What happens beyond the edges, along u and v. Default: repeat. */
  readonly wrap?: readonly [MapWrap, MapWrap];
  /** Shows single pixels as squares, as in drawings made of few pixels. */
  readonly nearest?: boolean;
}
/**
 * Images of a material, laid out by the `uvs` of the mesh. A mesh without them shows the plain values. They change the values of the
 * material before a finish runs. Only imported models have them: everything that the studio makes itself gets its look from code.
 */
export interface MaterialMaps {
  /** Colour, multiplied by `baseColor`. */
  readonly base?: TextureMap;
  /** Green times `roughness`, blue times `metallic`. */
  readonly surface?: TextureMap;
  /** Directions in the plane of the surface, with green up. `scale` makes them stronger or weaker. */
  readonly normal?: TextureMap & { readonly scale?: number };
  /** Colour, multiplied by `emission`. */
  readonly emission?: TextureMap;
  /** The surface has a hole wherever the alpha of `base` is below this. Without it alpha does nothing. */
  readonly cutoff?: number;
}

export interface Material {
  readonly name: string;
  /** Linear RGB. Metals: reflectance at normal incidence. */
  readonly baseColor: Vec3;
  readonly metallic: number;
  /** Perceptual roughness, alpha = roughness². */
  readonly roughness: number;
  /** 0 isotropic … 1 fully stretched along the surface tangent that the finish chooses. */
  readonly anisotropy?: number;
  /** Index of refraction, 1.5 when left out. It sets how much a surface that is no metal mirrors. 1 = not at all, as loose earth or grass seen as a whole. */
  readonly ior?: number;
  /** 1 = solid dielectric that light refracts through. */
  readonly transmission?: number;
  /** Beer-Lambert absorption per scene unit. */
  readonly absorption?: Vec3;
  readonly coat?: number;
  readonly coatRoughness?: number;
  /** Oxide or oil film in nanometres. Drives physically computed interference colour. */
  readonly filmThickness?: number;
  readonly filmIor?: number;
  readonly emission?: Vec3;
  /**
   * The surface shows its emission from both sides and nothing else: no reflection, no lamps, no light sent on. A path ends
   * there. For clouds, smoke and anything else whose finish has worked out the light itself. Not together with `transmission`.
   */
  readonly unlit?: boolean;
  /**
   * What one sees of it is mostly what it mirrors, although it is no metal, such as water. Moving pictures then keep the reflection
   * sharp wherever the finish leaves the surface smooth. Without it they smooth it together with the colour. Pictures at rest are the same.
   */
  readonly mirrors?: boolean;
  /**
   * Abbe number of a transmissive material, from 5 to 120. It says how little the glass spreads colours: 20 is a heavy flint,
   * 60 a plain crown. `ior` then holds at 587.6 nm. Without it every wavelength bends the same.
   */
  readonly dispersion?: number;
  /**
   * A transmissive sheet without thickness: light goes on straight or is reflected. With `filmThickness` it is a soap film
   * in air and shows interference colours. Model it as one surface, not as a closed body.
   */
  readonly thin?: boolean;
  /**
   * For thin things that light shines through without being clear: curtains, leaves, petals, paper, lampshades. The share of the
   * scattered light, from 0 to 1, that leaves on the far side. Model them as one surface, not as a closed body. Not for metals and glass.
   */
  readonly translucency?: number;
  /** Share of the light that goes straight on through the gaps between threads, from 0 (dense) to 1, where it meets the cloth square on. Less gets through at a slant. */
  readonly openness?: number;
  /** Lines per millimetre of a transmission grating on a `thin` sheet, from 10 to 3000. They stand across the tangent that the finish chooses. */
  readonly grating?: number;
  readonly maps?: MaterialMaps;
  readonly finish?: { readonly program: SurfaceProgram; readonly a?: readonly [number, number, number, number]; readonly b?: readonly [number, number, number, number] };
}

export interface InstanceSet {
  readonly name: string;
  readonly shape: Shape;
  readonly material: Material;
  readonly count: number;
  /** False when `sample` ignores time, so that a backend can upload once. */
  readonly dynamic: boolean;
  /** Writes `count` × 12 floats, object→world. Must be a pure function of `t` in seconds. */
  readonly sample: (t: number, out: Float32Array, offset: number) => void;
}

/** One-sided unless noted. `size` is full width and height, or diameter for discs. */
export interface AreaLight {
  readonly name: string;
  readonly shape: 'rect' | 'disc';
  readonly position: Vec3;
  /** The light faces this point. */
  readonly target: Vec3;
  readonly size: readonly [number, number];
  /** Linear RGB radiance. */
  readonly radiance: Vec3;
  /** Whether camera rays see the emitter. Reflections always do. */
  readonly visible?: boolean;
  /** 0 = uniform emitter … 1 = strong falloff to the edges, like a real softbox. */
  readonly falloff?: number;
  /**
   * Half angle in degrees, from 1 to 90, of the cone that the light leaves in, with a soft edge, like a honeycomb grid on
   * a studio lamp. `radiance` holds on the axis, so a narrower cone emits less in total. Default 90: no grid.
   */
  readonly spread?: number;
  /** Roll about the facing axis. */
  readonly roll?: number;
}

/**
 * A lamp whose light is followed forwards, photon by photon, through mirrors, glass, gratings and haze. It shows as a shaft
 * in the medium, as spots and focused caustics on surfaces, and as rainbows behind dispersive glass. Only the path tracer
 * draws it. It has no visible emitter.
 */
export interface BeamLight {
  readonly name: string;
  readonly shape: 'rect' | 'disc';
  readonly position: Vec3;
  readonly target: Vec3;
  /** Full width and height, or diameter for discs. */
  readonly size: readonly [number, number];
  /** Linear RGB power per square unit where the light leaves. A white matt card held there has 1/π of it as radiance. */
  readonly irradiance: Vec3;
  /** Half angle of divergence in degrees, from 0 (parallel, the default) to 60. */
  readonly spread?: number;
  /** 0 = even across the beam … 1 = concentrated on the axis. The power stays the same. */
  readonly falloff?: number;
  /** Roll about the axis. */
  readonly roll?: number;
  /**
   * Sends the light as a train of pulses that crosses the scene at a finite speed, and slower inside glass. In a loop,
   * speed × duration must be a whole number of spacings. The way from the scene to the camera takes no time.
   */
  readonly pulses?: {
    /** Scene units per second in air. */
    readonly speed: number;
    /** Scene units from one pulse to the next. */
    readonly spacing: number;
    /** Length of one pulse in scene units. It rises and falls as a raised cosine. */
    readonly length: number;
    /** Share of the light that burns between pulses, from 0 to 1. */
    readonly rest?: number;
    /** Scene units by which the train is ahead at time 0. */
    readonly lead?: number;
  };
}

/**
 * Smooth procedural sky or studio dome. `wgsl` defines `fn environment(d: vec3f) -> vec3f`, or
 * `fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f` to read the numbers `a` and `b`. Whatever moves belongs in them:
 * a number inside the text makes a new shader, and compiling one takes longer than drawing a picture. A function of the time
 * in seconds moves them without cooking anything again, such as clouds that drift.
 *
 * The text may also define `environment_soft` with the same arguments: the same light without fine detail. Rough and matt
 * surfaces and fog see that one, which costs less and makes less noise.
 */
export interface Environment {
  readonly wgsl: string;
  readonly a?: FourNumbers | ((t: number) => FourNumbers);
  readonly b?: FourNumbers | ((t: number) => FourNumbers);
}
export type FourNumbers = readonly [number, number, number, number];

/**
 * Fog, dust or haze that fills the scene. The WGSL must define `fn <id>(p: vec3f, a: vec4f, b: vec4f) -> f32`, the
 * extinction per scene unit at a world-space point. It must not be negative. Light scatters once per path segment.
 * It may read `frame.time`, the time in seconds, so fog drifts without cooking anything again.
 *
 * Two more functions are optional and save marching. `fn <id>_depth(o: vec3f, d: vec3f, t: f32, a: vec4f, b: vec4f) -> f32` says how
 * much stands between a point and a light that is `t` away in the direction `d`. Light of the surroundings has `t` = 1e30. It may add
 * a pattern far away, such as the waves of a surface of water, which then falls through the fog as shafts of light.
 * `fn <id>_reach(o: vec3f, d: vec3f, a: vec4f, b: vec4f) -> f32` says how far along a ray there is anything.
 */
export interface Medium {
  readonly program: SurfaceProgram;
  readonly a?: readonly [number, number, number, number];
  readonly b?: readonly [number, number, number, number];
  /** Share of the extinguished light that scatters on, per channel. */
  readonly albedo: Vec3;
  /** Henyey-Greenstein g. 0 scatters evenly, towards 1 mostly forwards. */
  readonly anisotropy?: number;
  /** Scene units. Beyond this distance along a segment the medium is taken as empty. */
  readonly maxDistance?: number;
  /** Also scatters the light of the environment. Without it, haze shows lamps only and is black under a grey sky. */
  readonly sky?: boolean;
}

export interface SceneValue {
  readonly kind: 'scene';
  readonly instances: readonly InstanceSet[];
  readonly lights: readonly AreaLight[];
  readonly beams?: readonly BeamLight[];
  /** World-space box in which beams are also seen in mirrors and through glass, at the resolution of a coarse grid. */
  readonly beamRegion?: { readonly min: Vec3; readonly max: Vec3 };
  readonly environment?: Environment;
  readonly medium?: Medium;
}

export interface CameraPose {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up?: Vec3;
  /** Millimetres on a 36 mm wide sensor. */
  readonly focalLength: number;
  /** Lens aperture. Infinity disables depth of field. */
  readonly fStop: number;
  /** Scene units. Defaults to the distance to the target. */
  readonly focusDistance?: number;
}
export interface CameraValue {
  readonly kind: 'camera';
  readonly sample: (t: number) => CameraPose;
}

/** Rigid or affine motion as a function of time. */
export interface MotionValue {
  readonly kind: 'motion';
  readonly dynamic: boolean;
  readonly sample: (t: number, out: Affine) => void;
}

/** A field exists on both processors. `wgsl` defines `fn <id>(p: vec3f, t: f32) -> f32|vec3f`. */
export interface ScalarField { readonly kind: 'scalar-field'; readonly id: string; readonly wgsl: string; readonly at: (p: Vec3, t: number) => number }
export interface VectorField { readonly kind: 'vector-field'; readonly id: string; readonly wgsl: string; readonly at: (p: Vec3, t: number) => Vec3 }

/** Two surfaces that meet, such as a pair of teeth. */
export interface Contact { readonly t: number; readonly at: Vec3; /** Speed of the parts at that place, in scene units per second. */ readonly speed: number; /** Which part, such as the number of a planet or a ball. */ readonly part: number; /** How much it matters, from 0 to 1, where the mechanism knows it. */ readonly weight?: number; /** End in seconds of something that lasts. */ readonly until?: number }
/**
 * Moments that one mechanism makes. They are sorted, lie in [0, duration) and are equal for equal parameters. In a loop
 * the end is the start of the next round, so an event at the seam stands at 0 and never at `duration`.
 */
export interface ContactStream { readonly kind: 'contacts'; readonly title: string; readonly says: string; readonly events: () => readonly Contact[] }
/** Parts that slide or roll without a break. */
export interface SlidingStream { readonly kind: 'sliding'; readonly title: string; readonly says: string; readonly parts: number; readonly sample: (t: number, part: number) => { readonly at: Vec3; readonly speed: number } }
export type EventStream = ContactStream | SlidingStream;
/** What a machine does over time, for sound and for everything else that answers to it. Found only when somebody asks, so a cook costs nothing more. */
export interface EventsValue { readonly kind: 'events'; readonly streams: Readonly<Record<string, EventStream>> }

/** Extend by declaration merging: `declare module '@genesis/sdk' { interface ValueTypes { smoke: SmokeGrid } }`. */
export interface ValueTypes {
  scene: SceneValue;
  mesh: MeshData;
  material: Material;
  camera: CameraValue;
  motion: MotionValue;
  scalarField: ScalarField;
  vectorField: VectorField;
  events: EventsValue;
}
export type ValueTypeName = keyof ValueTypes & string;

/** Definition of `Surface` that every surface program may read and write. Coordinates are object space. */
export const SURFACE_WGSL = /* wgsl */ `
struct Surface {
  p: vec3f,          // object-space position
  n: vec3f,          // geometric object-space normal, read only by convention
  shade_n: vec3f,    // object-space shading normal, may be perturbed
  tangent: vec3f,    // object-space direction of the brushing, need not be normalised
  base: vec3f,
  roughness: f32,
  anisotropy: f32,
  film: f32,         // nanometres
  coat: f32,
  footprint: f32,    // approximate size of one pixel in object units, for filtering detail
  seed: f32,         // per-instance random number in [0,1)
  data: vec4f,       // what a traced shape reports about the point, zero for other shapes
  emission: vec3f,   // radiance, starts as the material's. Paths that hit it see it, but it is not sampled as a light
  sky: f32,          // share of the surroundings that shows through, 0 to 1. Far ground dissolves into any sky with it
}
`;

export const emptyScene = (): SceneValue => ({ kind: 'scene', instances: [], lights: [] });

export function mergeScenes(...parts: readonly SceneValue[]): SceneValue {
  const environment = parts.findLast((s) => s.environment)?.environment;
  const medium = parts.findLast((s) => s.medium)?.medium;
  const beams = parts.flatMap((s) => s.beams ?? []), beamRegion = parts.findLast((s) => s.beamRegion)?.beamRegion;
  return {
    kind: 'scene',
    instances: parts.flatMap((s) => s.instances),
    lights: parts.flatMap((s) => s.lights),
    ...(environment ? { environment } : {}),
    ...(medium ? { medium } : {}),
    ...(beams.length ? { beams } : {}),
    ...(beamRegion ? { beamRegion } : {}),
  };
}

/** Places a scene's instances under a parent motion. Lights keep their own placement. */
export function transformScene(scene: SceneValue, parent: MotionValue): SceneValue {
  return {
    ...scene,
    instances: scene.instances.map((set) => {
      const local = new Float32Array(set.count * 12);
      const world = new Float32Array(12);
      return {
        ...set,
        dynamic: set.dynamic || parent.dynamic,
        sample: (t, out, offset) => {
          set.sample(t, local, 0);
          parent.sample(t, world);
          for (let i = 0; i < set.count; i++) multiplyAffine(world, local, out, offset + i * 12, 0, i * 12);
        },
      };
    }),
  };
}
