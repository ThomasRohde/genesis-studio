# ADR 0010 · One film clock

26 December 2026 · Proposed in the filmmaking branch

A shot in a scene chooses a camera and a default range. A director needs to use the same camera at other times and in more than one place. Baking the cut into another scene or a stack of complete films would either duplicate the source or tie timing to a render.

## Decision

Store the cut on the working film and in its takes. A clip has its own id, a source scene and shot, a range, an optional hold and an incoming transition. The **film rate** counts all frames from zero. Source time in seconds is `(from + offset) / fps` until the hold. It samples the existing animation and simulation. The camera, shutter and animation curves still live on the scene. The sequence cannot write over them.

Use `timeline` to place half-open ranges, `currentAt` to resolve the current and previous sample and `editSequence` to apply one batch to a copy. No renderer or view has a different formula for the cut. Markers stay at absolute film frames. The first transition fades from black, the last fade goes to black and other overlaps are dissolves. Require room for a full frame between transitions. An earlier production opens with an empty cut. Explicit addition avoids rendering every angle by accident.

A shot uses the ordinary film renderer with just the nodes reachable from the picture and this camera. The frame key includes those nodes and tracks, grade, sampling, output shape, selected angle, generators and engine code. It omits clip order, time range, notes, sound and codec. Keep a single locked store under `out/.sequence` for each key. Coalesce requested ranges. Reuse complete source images. Continue through the normal page recovery and pixel comparison path when adding frames. A quick count in the window is provisional. The writer inspects the PNGs before a job.

A cut is a streamed reel. A PNG goes straight to the existing encoder except where light must be mixed. Decode those source frames only and blend in linear light. Streaming bounds memory and avoids a long filter expression or a second sequence-sized copy on disk. Check the encoded packet count before publishing. The cues record the source and film ranges. Keep legacy `film.reel` lists and `render.video` working.

## Consequences

The film playhead can move independently of the source editor. Edit camera switches back to the real scene and its keyframes. Changes to time do not modify a source. The chosen angle follows the saved scene. If an angle disappears, the window asks for another one. Named takes preserve the saved pictures, scores and cuts. A preview is an actual file in Renders. Cache files are local and disposable.
A job stores the exact working cut and its sources in the render history. Continue requires the original settings, engine and code. Neither it nor a running job needs the film to stay at that revision. Saving a later edit cannot change the render in progress. A missing or changed dependency stops the job with the frames preserved. A source comparison can use a finished frame from a different range of the same camera.
