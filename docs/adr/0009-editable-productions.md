# ADR 0009 · One production, many editable scenes

26 December 2026 · Proposed in the filmmaking branch

A saved scene can play several cameras. A reel can join rendered clips. A film needs more than either. A director must be able to change a camera or a single line of a score, try the new cut, save it and return to an earlier one on another machine.

## Decision

Use a small JSON file for the film and the existing scene, animation, model and sound formats for the work it refers to. A film owns a copy of each scene and its score. Its creative direction, membership and editing history live in `scenes/saved/productions/<film>/film.json`. A named take has its own file in that folder with a frozen copy of those documents and scores. The desktop already keeps both folders outside the application. No database or running service is needed.

1. Film ids are independent of titles. Scene and take ids are stable within the film. The pair locates the working picture and score. This lets all current tools work on the same live scene.
2. A revision covers the ledger, picture documents, local generator texts and score files. A mismatched base stops a write. Undo and Redo move between up to 64 film edits, separately from the active scene's edit history. Agent Undo needs the exact last edit token. A subsequent human edit wins.
3. Checkpoints freeze the saved documents and scores. Opening one makes a new film. Undoing an addition leaves its files for Redo. New copies use new working names. Replacing a title never moves a file.
4. The manifest is published last, by rename. New allocations are rolled back on failure. A process killed between writes may leave an unreferenced scene or take. Retain the files for recovery. Never clean them up by guessing who owns them.
5. The portable form reuses the bounded `.genesis` container. Carry the chosen named takes, the referenced model files and the applicable local generators from the Library. On another machine review code before installing it, verify model content and check the scenes with that studio's registry. A different generator with the same identity is a conflict. Never replace it automatically.
6. Model ids name immutable content. Installed generators are shared programs. A checkpoint does not pin an older executable or every past revision of a shared generator. Carry a package before changing shared code. Keep the studio version and the dependencies with finished exports.
7. Do not copy caches, private agent records or an installation. The existing scene file format and single-scene transfers continue to work. Adoption is explicit when the person starts a film.

8. Treat film text as data. Preserve where creative direction came from. Clear any claim of local authorship at import. Show the brief and take notes on arrival. Only the person can adopt direction. Check scores in every included version with the isolated reader before offering to run code.
9. A damaged take is no reason to lose a good one. Name missing parts on export and let the person leave out takes. When copying a healthy version, keep the readable takes and say which were left behind.

## Alternatives considered

Embedding all working documents inside a second project format would split the editor, code tools and renderer between two stores. Linking to a mutable original would allow experiments to change an earlier production. One independent working document per scene avoids both problems. The extra disk use is mostly plain text. Large models are shared by content.
