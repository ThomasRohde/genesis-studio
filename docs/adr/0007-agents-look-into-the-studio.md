# ADR 0007: Agents look into the studio, and a person decides what they may do

Date: 2026-12-25. Status: accepted by the architecture owner. The project's owner asked for it, lets agents open views by themselves, and wants everything allowed at first.

An agent used to see its own pictures and the scene, but not what the person sees. It could not know that a view was closed, that a warning stood in the window, or that its change had made the scene slow.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | An agent reads a report of the window in words, and takes a picture only when it asks for one | Words are short and exact. Most questions need no picture | Each new thing in the window has to be added to `ui/report.ts` |
| 2 | The picture is the picture of the scene, never the whole window | The window can show unsaved code and texts that are nobody's business | An agent cannot judge the layout of the window by eye |
| 3 | The picture is the last drawing once more, into a texture of its own | The content of a canvas is gone after it was shown, and a new drawing could differ | None while the scene rests. While it plays, one more small pass |
| 4 | New messages and problems come with the answer to a change | An agent does not ask for what it does not expect | A change takes up to a second longer in a scene that is slow to build |
| 5 | An agent may open a view, and never closes, moves or resizes one | Opening helps the person to see. The rest is their desk | |
| 6 | Speed is measured in the render page, in turns, at the same moments of the film | Heat, other programs and the place in the film change the speed more than most edits do | It uses the graphics card for some seconds |
| 7 | Seven switches decide what agents may do, and all are on at first | The owner: permissive by default. A studio for learning should not ask at every step | Who wants less has to switch it off |
| 8 | The host keeps and checks the switches | A hidden button or a missing tool stops nobody | |
| 9 | A damaged settings file never allows more than before | A broken file must not open what a person closed | The person has to press a switch once |

## What this does not cover

- The switches hold for what an agent does **through the studio**. An agent in a terminal of its own that may write files can change the project and `.genesis/settings.json` too. The view says so. It can also read the token of the host, connect as if it were a window, and get the ticket of a person.
- A command that a person types in a terminal has no ticket of a window. It counts as an agent, so the switches hold for it as well.
- Code that an agent has written runs in the studio page after it was saved (ADR 0005), and so with the rights of that page.
- `studio.measure` measures the quick picture of the window, not the time that a film takes.
