# 0013 · A local queue for production exports

## Problem

Concurrent exports of one cut could collide on the first shared camera. A host that closed lost the order, even though its finished frames and the description of the cut survived. A person had to choose between waiting and guessing which export settings to repeat.

## Decision

Keep one worker in each existing render host. Admit a production export only after its cut and render record are on disk. A waiting ticket owns no renderer, open film or temporary sound. Count shared frames and recheck the original cut, code, permission and disk budget when a ticket reaches the front. Legacy scene jobs use the existing independent film locks. Separate hosts can still compete for a lock and are never allowed to write the same camera at once.

Every transition updates the cross-window list. Waiting, preparing, mixing, drawing and encoding all mean `running` to an existing client. The number ahead is local to this host. Report a moving estimate for drawing after several frames and name the other stages. Offer a budget based on source depth, unrendered pixels, sound and output format. Leave 2 GiB free. Different encoders and other writers can change the eventual cost.

Pause releases the ticket. Stop cancels it. Both abort a running encoder, remove temporary output and preserve completed frames. The next ticket can run. Check the signal and current authority again immediately before publication. A normal shutdown first requests a pause and gives the worker six seconds to finish cleanup. The existing heartbeat identifies an interrupted job after an abrupt exit. No restarted process starts spending time on the queue without a new decision.

A person can resume an unfinished local film from Renders. An agent can resume its own paused job during its run. A new job has its own output path and reuses the saved cut. If an engine or source change makes the old job unsafe, show the problem and leave it stopped. A later production edit alone does not invalidate the frozen job. The original delivery stays available until its replacement has been accepted. Hold a short file claim until admission. The replacement names the original in its own record. A busy original file can delay the dismissal without creating a second opportunity to resume.

## Consequences

The film, cut and shot caches retain their separate lifetimes. A video for the web and a master can share the same source frames if the picture settings match. A multi-machine scheduler, a background service and an automatic retry of a broken job would each add complexity without solving a current need.
