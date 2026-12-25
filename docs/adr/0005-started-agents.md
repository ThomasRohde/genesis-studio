# ADR 0005: The studio starts an agent, and the agent gets only the studio

Date: 2026-12-25. Status: accepted. The project's owner allowed a start button for Claude, Codex and Antigravity. The architecture owner agreed to the change of the host.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | The host can start three programs, found by file name in the folders of `PATH`. The page sends one of three words | A web page that starts programs must not be able to name one. There is no shell in between, so nothing can be quoted wrongly | Another program needs a change of `launch.ts` |
| 2 | The task never passes through the start. `work.ask` keeps it, and the agent fetches it with `work.wait` | No text of a person or a scene becomes part of a command line | The agent needs two calls before it begins |
| 3 | All three use the one MCP server, `packages/agent/src/mcp.ts`, over standard input and output | Each of them supports that, and the tools come from the same table as the CLI | None |
| 4 | A started agent has no shell, no files and no other tools that we can switch off, and stands in an empty folder outside the project | Nobody sits beside it to answer questions. Everything it does goes through the host, which knows pauses, held values and undo | It cannot run tests |
| 5 | `GENESIS_STARTED=1` takes away the commands that are marked `destroys`, and `host.stop`, `job.cancel` and `studio.open` | A client asks a person before it runs the first kind, and here nobody can answer. The others end or open something for somebody else | It cannot write source, and not save over a project. The owner decides whether that changes |
| 6 | One started agent at a time, for two hours at most. It ends with the host and with everything that it started | It uses the person's allowance | |
| 7 | The environment of the host is cleaned of `CLAUDE*`, `ANTHROPIC*`, `CODEX*`, `OPENAI*`, `GEMINI*` and `GENESIS*` | A host is often started by an agent and carries its session and address. Without keys each program uses the account that is signed in | A person who uses an API key for these programs cannot start them here |

## The three programs

Checked on 2026-12-25 on Windows with Claude Code 2.1.357, Codex 0.178.0 and Antigravity 1.6.2.

- **Claude**: `claude -p --restricted --tools "" --strict-mcp-config --mcp-config … --allowedTools mcp__genesis-studio__* --permission-mode dontAsk`. What is not on the list is refused.
- **Codex**: `codex exec --ignore-user-config --sandbox read-only -c approval_policy="never"`, where "never" means that it refuses instead of asking. `default_tools_approval_mode = "approve"` holds for this server only. Without the person's settings it uses its usual model. The npm version is a `.cmd` file, so the real program inside the package is started.
- **Antigravity**: `agy acp --stdio`, the Agent Client Protocol. Google allows a window of someone else's over this protocol ([FAQ](https://antigravity.google/docs/faq/)). It takes the server for one session, so nothing is written into the person's settings. It asks before each call: `answer` says yes to calls of `genesis-studio-window` and no to everything else. After a no it ends its turn, so it is told to go on without. It also loads the servers of the person, but cannot use them.

## Limits

- `by: 'person'` rests on the ticket of a window (ADR 0004). A web page from elsewhere cannot get one, because the host checks the token, `Host` and `Origin`. A program on this computer could, but it can start these programs without us. Scene and library code runs in the studio page, so code that somebody writes there could press the button too. It could start one of the three with the fixed prompt, and nothing else.
- When the host crashes, the agent loses its tools and ends by itself. It cannot start a new host.
- The log of the last run is `.genesis/<host>/agent.log`. It holds what the program wrote.
