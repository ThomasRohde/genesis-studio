# ADR 0005: The studio starts an agent, and the agent gets only the studio

Date: 2026-12-25. Status: accepted. The project's owner allowed a start button for Claude, Codex and Antigravity. The architecture owner agreed to the change of the host.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | The host can start three programs, found by file name in the folders of `PATH`. The page sends one of three words | A web page that starts programs must not be able to name one. There is no shell in between, so nothing can be quoted wrongly | Another program needs a change of `launch.ts` |
| 2 | The task never passes through the start. `work.ask` keeps it, and the agent fetches it with `work.wait` | No text of a person or a scene becomes part of a command line | The agent needs two calls before it begins |
| 3 | All three use the one MCP server, `packages/agent/src/mcp.ts`, over standard input and output | Each of them supports that, and the tools come from the same table as the CLI | None |
| 4 | A started agent has no shell, no files and no other tools that we can switch off, and stands in an empty folder outside the project | Nobody sits beside it to answer questions. Everything it does goes through the host, which knows pauses, held values and undo | It cannot run tests |
| 5 | `GENESIS_STARTED=1` takes away the commands that are marked `destroys`, except `source.write` and `sound.write`, and also `host.stop`, `job.cancel` and `studio.open` | A client asks a person before it runs the first kind, and here nobody can answer. The two that stay have an undo in the studio. The others end or open something for somebody else | It cannot save over a project |
| 6 | One started agent at a time, for two hours at most. It ends with the host and with everything that it started | It uses the person's allowance | |
| 7 | The environment of the host is cleaned of `CLAUDE*`, `ANTHROPIC*`, `CODEX*`, `OPENAI*`, `GEMINI*` and `GENESIS*` | A host is often started by an agent and carries its session and address. Without keys each program uses the account that is signed in | A person who uses an API key for these programs cannot start them here |
| 8 | A started agent writes generators, shaders and scenes, and never the app. The folders are those of the editor (ADR 0003) | The owner: "It may write the source! It is the major feature". New generators are what the studio is for | An agent that needs a new feature of the engine has to say so |
| 9 | `source.write` of any agent tries the draft first: names that lead out of a picture, types, a run in the sandbox with every new generator alone, and the shader compiler. What needs the GPU is checked after the write, which is taken back when the open scene gets new errors (`drafts.ts`) | A person sees the red line in the editor and does not save. An agent needs the same answer, and the open scene must never break | About one second for each try, and three for a write |
| 10 | A new generator is one file in `packages/library/src/made/`, and the host keeps the list of that folder. The id must be new | Two agents never edit the same list, and undo is one file. The last generator with an id wins, so a second one could change films without a word | Files there have flat names |

| 11 | The page may add a model and an effort. The effort is one of five words, and the name of a model has only letters, digits, dots and dashes and never begins with a dash | A person knows best what a task may cost. Such a name can never be an option of the program, so it cannot switch off a check. `agent.models` asks the program which models the account has | Opening the choice runs the program for some seconds |
| 12 | The host reads the stream of each program and tells the windows in words what goes on (`launch-read.ts`, `work-live.ts`). It keeps nothing of it when the program ends | A round takes minutes, and a view that shows nothing looks broken. The steps stay the only record of what changed | A new version of a program may name things differently. A line that a reader does not know counts as a sign of life and nothing more |
| 13 | The host also looks in the folders where the installers of the three put their programs, and `agent.look` reads `PATH` again. `agent.signed` runs the status command of a program and passes on only yes or no | An installer does not always change `PATH`, and a host that runs already does not see the change. A person who is not signed in needs one clear message | The folders and commands are those of today, see `launch.ts` |
| 14 | The studio shows the lines that install and sign in, and never runs them itself. In the desktop app a press opens a terminal with the sign-in of one of the three | Installing a program and signing in are the person's own steps | One window more |

## The three programs

Checked on 2026-12-25 on Windows with Claude Code 2.1.357, Codex 0.178.0 and Antigravity 1.6.2.

- **Claude**: `claude -p --restricted --tools "" --strict-mcp-config --mcp-config … --allowedTools mcp__genesis-studio__* --permission-mode dontAsk`. What is not on the list is refused. With `--output-format stream-json --verbose --include-partial-messages` the input of a tool arrives while it is written, so the view shows code as it is typed.
- **Codex**: `codex exec --ignore-user-config --sandbox read-only -c approval_policy="never"`, where "never" means that it refuses instead of asking. `default_tools_approval_mode = "approve"` holds for this server only. Without the person's settings it uses its usual model. The npm version is a `.cmd` file, so the real program inside the package is started. `--json` names each tool when it begins and ends, with its whole input.
- **Antigravity**: `agy acp --stdio`, the Agent Client Protocol. Google allows a window of someone else's over this protocol ([FAQ](https://antigravity.google/docs/faq/)). It takes the server for one session, so nothing is written into the person's settings. It asks before each call: `answer` says yes to calls of `genesis-studio-window` and no to everything else. After a no it ends its turn, so it is told to go on without. It also loads the servers of the person, but cannot use them.

## Limits

- `by: 'person'` rests on the ticket of a window (ADR 0004). A web page from elsewhere cannot get one, because the host checks the token, `Host` and `Origin`. A program on this computer could, but it can start these programs without us. Scene and library code runs in the studio page, so code that somebody writes there could press the button too. It could start one of the three with the fixed prompt, with a model and an effort, and nothing else.
- Code of an agent runs in the same page after it was written. `outside` refuses the names that lead to the network, the page or storage. It stops mistakes, and it is no wall against code that hides a name on purpose. The editor shows every file.
- `pnpm check` runs the library in Node, so look at new files in `made/` before you run it.
- When the host crashes, the agent loses its tools and ends by itself. It cannot start a new host.
- The log of the last run is `.genesis/<host>/agent.log`. It holds what the program wrote.
