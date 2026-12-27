# 0014 · Check a film and recover the cut

## Decision

Keep the existing cut sheet beside a sequence export. Give it a record of what actually came out of the encoder. Check the movie before publication and a second time on demand. Treat recovery of an editable production as a separate question.

## Why

Rendering takes much longer than deciding to try another ending. After an export the saved cut can change. A copy of the movie can also change. The two need different checks. A successful export alone tells us little about either later event.

## What stays where

- The movie carries its recording disclosure. Its `.cues.json` carries the cuts, soundtrack plan, export options, application version, source fingerprints, actual stream formats, file size, file hash and a checksum of the sheet. No scene code or recordings travel in the sheet. Film, track and marker names are intended to travel with it.
- A plain checksum detects accidental damage. Anyone with write access could replace both files. Never trust a checksum as proof of who made a film.
- The private job holds the actual editable snapshot. On the original installation, check the snapshot, program, models and recording receipts before offering to duplicate it. Compare engines separately. When only an engine has changed, warn that a fresh export can differ. The exact engine is still required to resume rendering into an existing cache. Copy the snapshot into a new production. No command reads executable material from a delivery sheet. For another installation use the project file and its normal trust and recording decisions.
- Picture storage can be recreated. The person sees eligible preview and final sizes separately. Do a second inventory before removal, hold each shot lock while working, and leave unexpected files, folders and interrupted work in place. Removing some working pictures and then stopping is safe. Count again before clearing any more. New tickets include their shot keys and an integrity check independent of the installed engine. Allow an inventory even if an older job cannot be identified, and block removal until it is safe.

## Trade-offs

Counting packets and reading the complete output costs local I/O. Checks can be stopped. Cache inventory is an estimate until the worker has checked the actual PNG chunks. Older exports can still play. Older jobs may require their original code to recover. A binary match across drivers, operating systems or encoders is not promised.
