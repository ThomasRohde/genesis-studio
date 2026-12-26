# 0012 · Compare takes and keep individual changes

Accepted for the 1.4 candidate. Extends [the production ledger](0009-editable-productions.md).

## Problem

The picture in a window, the sound in a scene and the film under review can change independently. Applying a suggestion to the working scene to demonstrate it loses the starting point. Copying an entire production for every suggestion makes it hard to keep just the light or a camera move. A timestamp alone drifts to a different shot after a trim.

## Decision

Use an ordinary named take for a proposal. Generate it from the saved cut or another take by trialling the existing scene, sequence and mix commands. Record its origin and a digest. A proposal never needs a running agent for playback or adoption. The preview path compiles the chosen snapshot with the same renderer and sound workers as the film.

Derive selectable differences with the same field descriptions and inverse edits as scene review. A person chooses at most one value per field. Tracks travel with the setting. The cut, the soundtrack and each scene's score are separate whole choices. Trial the combination again and check the revision after every asynchronous trial. Allocate new working files only for affected scenes. Publish by changing the ledger once. Undo and Redo follow the links to those files.

Keep discussions and decisions outside the undo cursor. A thread anchors a shot, clip and source sample, including the offset into a hold. A split keeps the original clip family. A duplicate starts a new family. An ambiguous or missing sample stays out of the cut. Take comments stay on that take. A person may resolve, reopen, set aside, restore or adopt. The agent can describe an experiment and reply. A decision records the exact choices and a reason. A past decision is history and never a standing instruction.

## Consequences

- More disk space for text and code in exchange for an independently editable earlier picture. Recordings, models and custom generator definitions remain shared dependencies. A take cannot recover an overwritten generator definition. Keep portable copies for that purpose.
- A proposal cannot splice two incompatible edits. Rejected takes stay available. Recovering a whole earlier production as a copy still works.
- Export of discussions and decisions is opt-in. Exclude threads and decisions for omitted takes. Imported authorship is always marked. Review prose never grants a permission.
- During comparison the longest preview supplies time, one version supplies sound, and pausing aligns the videos to one frame. A still is a source picture. Motion previews include transitions and the mix.
## Leaving an edition

Switching scene files first protects a distinct saved cut as a recovery take. The digest includes the picture and score on disk. A matching readable take can serve the same purpose. This covers Undo, Redo and clearing a redo branch. The host checks both picture and score destinations immediately before a write. Another window may keep editing its copy and save under a separate name. An open score round must finish before the scene is exchanged.

Studio cooks proposed and combined pictures with a separate cooker. This checks generator constraints, such as a path with repeated neighbouring points, that the type checks alone cannot detect. A trial at scene start does not replace reviewing the moving result.
