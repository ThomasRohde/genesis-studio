import type { JSX } from 'preact';

/** Stands in for `source.tsx` on a frozen host, which keeps the source it started with. The editor would only slow its start. */
const Kept = (): JSX.Element => <p class="hint opening">This studio runs from a copy of the source and keeps it until it stops. Open the normal studio to read and change code.</p>;
export { Kept as Code, Kept as Files, Kept as Problems, Kept as Explain, Kept as Sketch, Kept as SketchPicture, Kept as SketchWgsl };
