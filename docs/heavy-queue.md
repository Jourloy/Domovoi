# The queue of heavy programs

The first version was made in December 2026: `desktop/src/heavy.js`, `domovoi heavy` in `desktop/src/cli.js`, the
`maxHeavy` setting. The weight of a program (`--slots`) and slots by load (`desktop/src/capacity.js`, the `heavyAuto`
setting) were added later, then the `memoryGuard` setting. The questions in "What to check" are still open.

The tray app runs up to `maxParallel` agents at once (up to 10), and each starts Unity in batch mode, Blender or a game
build by itself. The app's limits count agent sessions, not these processes. Three agents in three Unity projects are
three editors at the same time: memory runs out, the Mac goes into swap, tests fail on timeouts. With Blender this
already happens: parts of a model and asset sets run in parallel by design (`prompts/model-parts.md`).

The goal: heavy commands of all runs on this computer go through one queue with a limited number of slots.

## Personal sessions

In the tray app, **Settings → Local agents → Connect** adds a user-level `PreToolUse` command hook for each
selected client. This works on macOS, Windows and Linux. **Disconnect** removes the matching entry.
Start a new local session after either change. Keep Domovoi running. You can check a connection by asking the
client to run a build and watching **Overview → Heavy slots**. The settings card reports what is installed.
The client decides which hooks it trusts and loads.

| Client | User file | Shell tools |
| --- | --- | --- |
| [Codex](https://learn.chatgpt.com/docs/hooks) | `~/.codex/hooks.json` or `$CODEX_HOME/hooks.json` | Bash, including unified exec. Review the hook in Settings → Hooks or `/hooks` first. |
| [Claude Code](https://code.claude.com/docs/en/hooks) | `~/.claude/settings.json` or `$CLAUDE_CONFIG_DIR/settings.json` | Bash and PowerShell |
| [Antigravity](https://antigravity.google/docs/hooks/) | `~/.gemini/config/hooks.json`, group `domovoi-heavy` | run_command |

The hook in `desktop/src/hooks.js` adds the absolute path of the installed command and `heavy --agent <client> --`
before recognized programs. The agent's own shell runs the result. The hook never starts the program or waits for
a slot. No application tokens, command arguments or transcripts go to the queue. The tray window shows the
client, a short request identifier, the folder name and the program. The site's Now page and history show a
generic local program. Personal commands occupy heavy slots and participate in load measurements. They create
no issues or runs, and use none of the agent or daily limits.

The app creates a private temporary directory and records its path in `bin/queue` beside the launcher.
`commands.serveLocal` accepts only queue messages in that directory, even when MCP is off. The shell only needs
read access to the launcher and write access to the temporary directory. With the app closed the wrapper fails
before starting a program. Automatic updates wait for personal work. Quitting manually drops the in-memory
queue and leaves running personal commands under their clients' control.

Detection covers common build tools, package scripts, engine batch commands and Blender (see `desktop/src/builds.js`).
Tools launched outside a local shell, hosted sessions, clients with disabled hooks, arbitrary scripts, shell
substitutions and here documents can bypass detection. Use the command shown in Settings for these local scripts.
Never wrap the same operation twice. If a shell limits command duration, allow time for the queue or run in the background.

## Build locks

A build takes its slots and the lock for its checkout together. Known builds take the lock automatically.
Use `domovoi heavy --build -- PROGRAM ARGS` for an unrecognized build. The CLI resolves the target directory,
including common options such as `--manifest-path`, `--prefix`, `-C` and `--path`, and follows directory aliases.
The lock key is a digest of the Git checkout root, including for linked worktrees. Outside Git it uses the nearest
recognized project directory or the working directory. This serializes builds across subfolders of one repository.
Separate worktrees can build at the same time. Shared outputs outside these folders need `--exclusive`.

A build blocked by another build in its checkout uses no slots. Work in other checkouts can pass it while it
waits, in request order within each checkout. A request for all slots still holds the line. Renders in Blender
use slots without locking the folder. A copy with an automatic build takes the lock before the fast-forward
and holds it until the build ends. Release builds already take every slot.

## The command for an agent

```
domovoi heavy [--build] [--slots N | --exclusive] [--limit MIN] -- <program> <arguments…>
```

- Waits for a slot, starts the program itself, passes on its output and returns its exit code.
- The program is started by `cli.js` with the agent's rights: in the sandbox if the command runs in the sandbox, and
  outside it if the agent asked to run the command outside. The app does not start other people's programs, so the
  sandbox is not opened.
- `--slots N`, 1–8, is how many slots the program takes, one without the flag. A slot is about 6 GB of memory and 4
  processor cores. If the computer has fewer slots than the program asks for, it takes all of them.
- `--exclusive` takes all the slots: packaging or exporting a whole game, and measurements next to which nothing should
  run.
- An owner sets the run time limit in minutes on the site (`heavyMinutes`, 1–240, 60 by default); `--limit` can only
  shorten it. Waiting does not count towards the limit. At the limit the program gets SIGTERM, SIGKILL after 20 seconds,
  and the command exits with code 124, like `timeout(1)`.
- While it waits, it writes its place and who holds the slots to stdout once a minute (the wrapper drops the stderr of
  an ordinary `domovoi` command, and for `heavy` leaves it to the program):
  `domovoi: waiting for a heavy slot, 2nd in line; DOM-7 runs blender for 12 min`.
- The app knows the issue number of a managed run. Personal commands need no issue number.

Examples for prompts:

```
domovoi heavy -- blender --background --factory-startup --python-exit-code 1 --python build.py
domovoi heavy -- UnrealEditor-Cmd Game.uproject -run=DataValidation
domovoi heavy --slots 2 -- pwsh -File Tools/Build.ps1 -ParallelActions 8
domovoi heavy --limit 30 -- unity test . --mode EditMode --output editmode.xml
domovoi heavy --exclusive -- godot --headless --export-release "macOS" build/game.zip
```

These count as heavy: game engine editors in batch mode (`Unity -batchmode`, `unity test|run|build`, `godot --headless`,
`UnrealEditor-Cmd`, `RunUAT`), Blender and player builds. Quick commands like `domovoi`, `git status` and `npm --version` can run directly.

## The protocol between `cli.js` and the app

It uses the same request and response files in the run's folder (`commands.serve`). All requests are short, so the 90
second wait for an answer stays as it is.

1. `heavy-take { token, slots, exclusive, program, limit }`, every 2 seconds. `limit` is the limit from `--limit` in
   minutes, needed only for display. The answer is `{ granted: true }` or
   `{ granted: false, position, running: [{ issue, program, seconds }] }`. The first request joins the queue. `token` is
   a `randomUUID()` from `cli.js`.
2. After `granted`, the program starts and `heavy-beat { token }` is sent every 10 seconds.
3. After the program exits, `heavy-done { token, code, seconds }`.

A slot or a place in the queue is freed if:

- `heavy-done` came;
- there was no `heavy-take` or `heavy-beat` for 30 seconds: `cli.js` was killed ("Places of those who wait" tells what
  happens if it was not);
- the run ended (`desk.stop()` in `runner.js` removes everything held by the run's folder);
- the app was closed: the queue lives only in memory.

For personal commands the app checks whether the wrapper is still alive after a missed heartbeat, so sleep does
not release an active build lock. It uses that PID to measure the process tree and never to kill it.

`heavy-*` are service requests of `cli.js`, not commands for an agent. Do not add them to `COMMANDS`: the `mcp.test.js`
test requires an MCP tool for every command. `serve()` answers them with a separate handler.

## The queue in the app

`desktop/src/heavy.js`, one object per app; `Runner` holds it, and `serve()` gets it through `runApp`.

- The number of slots is `maxHeavy` from the site's settings, or as many as `capacity.js` has counted if `heavyAuto` is
  on.
- The order is by the first `heavy-take`. The head starts when as many slots are free as it needs: `--slots` or all.
- While the head does not fit, those behind it wait too. Otherwise `--exclusive` and `--slots 2` would wait forever
  behind a stream of short jobs. The price: short jobs stand behind a build. If that gets in the way, add overtaking by
  the log, as in unity-q.
- `snapshot()` returns `running` and `waiting`: the run, the name of the program, since when, the number of slots, and
  for `running` also their numbers and the limit in minutes. The numbers do not change while the program takes the same
  number of slots.

Stopping a run by hand needs nothing new. `cli.js` starts the program without `detached`, so it stays in the agent's
process group, and `Runner.stop()` ends it together with the agent, as it does with Blender now.

## Slots by load

An owner turns on "Adjust the slots to the computer load" (`heavyAuto`) on the site. Then each app counts the slots for its
own computer, and `maxHeavy` has no effect (`desktop/src/capacity.js`).

**How many slots there can be.** One for every 4 cores (logical) and one for every 6 GB of memory beyond 4 GB for the
system, whichever is less, from 1 to 8. A MacBook with 14 cores and 36 GB has 3 slots, a PC with 32 threads and 64 GB
has 8, a laptop with 8 cores and 16 GB has 2.

**What other programs take away.** Every 15 seconds the app reads the list of processes, memory and the graphics card.
It counts the process trees of active agents, personal wrappers, copy builds and releases as its own. Everything else is
foreign load: the person's programs, the system, and what agents started bypassing the queue.

| What | How many slots fit | Why |
| --- | --- | --- |
| Memory | (all − foreign) / 6 GB, to the nearest whole number | It cannot be shared, but the system pushes out the inactive part: a slot goes when less than half of it is left |
| Processor | (all cores − those taken by foreign programs) / 4, rounded up | Core time is shared: a slot goes when foreign programs have taken all of it |
| Graphics card | all slots × (100% − foreign load) / 60%, rounded up | The first 40% do not count: that is what the screen, the browser and video take |

There are as many slots as fit by the busiest of the three, but at least one: otherwise the queue on a loaded computer
would never move. A pause stops everything.

**When the number changes.** It goes down when there is no room for a slot in two measurements in a row (half a minute):
starting an app or opening a tab changes nothing. It goes up when there was room in eight measurements in a row (two
minutes): a pause in a game does not start an extra build. Programs that are already running are not stopped; the next
one waits until as many slots are free as it needs under the new number. Before the first measurement there is one slot.

**If the agent got the weight wrong.** The app sees how much memory and how many cores a run really takes. If it is more
than the agent asked for in two measurements in a row, the run takes more slots and the next one does not start. If it
is less in eight measurements in a row (two minutes) since the program started, the extra slots are freed, but one
stays: an Unreal build asks for two slots and then only waits for a build in another copy of the project to end. This
does not happen at once, because a game engine takes up memory gradually; if the load grows later, the slots come back.
Slots set by hand do not change with load.

**Where the data comes from.** Processes come from `ps`, on Windows from `Win32_Process` through PowerShell. Only Macs
with Apple processors report the graphics card's load by process (`ioreg`, `AGXDeviceUserClient`). On other computers
the foreign load of the graphics card is known only while none of our heavy programs run, and stays as it was while they
work; graphics cards other than NVIDIA are not counted there. A process that detached from the agent and was left
without a parent counts as foreign.

## Places of those who wait

A run that waits for a slot in the queue keeps its place in `maxParallel`: its agent, the agent's servers and shells
hold memory all the same. Only a light issue may start past those that wait (`Runner.busy()`), as it never joins their
line. At most three light runs go on at once (`LIGHT_MAX`), checks of how heavy an issue is among them, whether anybody
waits or not. So with `maxParallel` 4 there are at most four usual runs, and at most seven runs with the light ones.

In version 0.8.0 each waiting run made room for one more issue of any kind, without a limit. On a computer with one slot
and a long backlog 63 runs gathered in the line, and memory ran out. Do not bring this back.

A program that was silent for 30 seconds loses its slot. If its heartbeat comes again, the program has been running all
along: the computer was too busy or asleep. It takes its slot back, even past their number, and the next one waits.
Otherwise every such pause would add one more heavy program.

## Keeping memory free

An owner turns on "Keep some memory free" (`memoryGuard`) on the site. Then the app starts nothing new while the
computer's memory runs short (`Runner.spare()`). It reads the memory every 15 seconds and before it takes issues from
the queue.

- An eighth of the memory stays free: 2 GB of 16, 8 GB of 64.
- A new run needs 1 GB beyond that, a heavy program 6 GB for each slot it takes. What started less than two minutes ago
  counts in full, as it has not taken its memory yet.
- If no heavy program is running, the next one needs only the eighth to be free. Otherwise on a small computer the queue
  would never move.
- This holds for runs of all kinds, those outside `maxParallel` too. "Start now" goes past it, as it does past the other
  limits.
- What already runs is not stopped, so a program that grows a lot can still use the memory up.
- An issue that waits for memory is marked `low memory` in the queue, and the slots say that the next program waits for it.

It works with slots set by hand and with slots by load. The latter count off only what other programs take and always
leave one slot, and they do not hold back new runs.

## Light issues

A light issue is one that needs no heavy programs. It does not wait for a slot in the queue.

The agent decides on the load, a person does not choose it:

1. When grooming the backlog, the agent records the load as it moves the issue on:
   `domovoi update <ID> --light yes|no --status …` (`prompts/groom.md`). If it asked questions, the mark is set by the
   run that answers the owner's comment and moves the issue (`prompts/comment.md`). Such an issue is not checked again
   before work. What counts as light is written for all runs in `prompts/light.md`.
2. Before work on an issue with `Issue.light: null`, the app starts its agent for a check (`check`, `prompts/check.md`).
   The agent reads the issue, records `domovoi update <ID> --light yes|no` and finishes. The check itself is light, does
   not change the issue's status and does not count towards the daily limit.
3. The issue stays in the queue, now with the mark. The agent continues the work in the same session as the check. If it
   recorded nothing or the run failed, the app itself marks the issue as ordinary.
4. `domovoi heavy` refuses in a light run. When the agent sees that the issue is heavier, it changes the mark to
   `--light no` and finishes. The app returns the issue to the queue as an ordinary one and later continues the same
   session.

The mark stays with the issue: if it is sent back after an evaluation, there is no second check.

- The limits per project and per day, pauses and the order of the queue apply to light issues too.
- The mark applies to work on an issue and to replies to comments. It does not concern videos, 3D models, creating a
  project, grooming, the council and evaluation.
- Analyses and references have no mark: they run outside `maxParallel`, beside the others (`ASIDE` in
  `desktop/src/runner.js`, "How agents work" in `docs/api.md`).

## The setting

`Automation.heavyAuto: boolean`, `false` by default: slots by load instead of `maxHeavy`.

`Automation.maxHeavy: number`, 1–4, 1 by default. One batch Unity or Blender takes several gigabytes, so one slot is
safe on any computer; an owner raises it themselves.

`Automation.heavyMinutes: number`, 1–240, 60 by default: how many minutes one program may run. The app gives it out
together with the slot, and `domovoi heavy` stops the program by it.

`Automation.memoryGuard: boolean`, `false` by default: nothing new starts while memory runs short.

By the project's rule the site holds the setting, not the app:

- `backend/`: the migrations `0037_heavy_slots.sql`, `0044_heavy_minutes.sql`, `0079_heavy_auto.sql` and
  `0097_memory_guard.sql`, `automation.rs`, the check of ranges; without these fields in a `PUT` the values stay as they
  were, so that an old app and an old form do not reset them;
- `docs/api.md`, "How agents work";
- the site: `frontend/lib/api.ts`, `frontend/components/automation.tsx`;
- `desktop/src/work.js`: `maxHeavy`, `heavyAuto`, `heavyMinutes` and `memoryGuard` in `NOTHING` and `resolve`.

## What the app shows

- In the run log: `⏳ heavy: blender waits, 2 in line`, then `▶ heavy: blender`, then `■ heavy: blender, 12 min, code 0`.
- On Overview, in the first window, `load`: the computer's load over the last minute, CPU, GPU and RAM, and swap too on
  macOS (`desktop/src/machine.js`). The app's window asks for it every 2 seconds, only while Overview is on screen. The
  GPU is visible on macOS (`ioreg`) and with NVIDIA cards (`nvidia-smi`); other computers do not have this tile.
- Next, the `heavy slots` window: all the slots with their numbers. A taken one has the pixel mark of the program (a
  cube for Blender, a gamepad for a game engine, a window with code for the rest, `desktop/src/ui/programs.js`), its
  name, the issue, the agent and how many minutes of the limit have passed; `--exclusive` takes up the whole window, and
  a program with several slots shows their numbers. Below the slots is what other programs have taken the computer up
  with, if that leaves fewer slots, and who is waiting, in order.
- In the `working now` window, a run that waits for a slot is marked `waits for a heavy slot`.

## Prompts

- `prompts/system.md`: the rule that heavy commands go only through `domovoi heavy`, the list of what is heavy, how many
  slots to ask for, `--exclusive` for packaging a whole game, and running long commands in the background where the CLI
  can.
- `model-modeling.md`, `model-parts.md`, `model-animating.md`, `model-finding.md`, `evaluate-model.md`,
  `asset-modeling.md`: Blender through `domovoi heavy --`.

## What to check before building it

1. **Timeouts of agents' tools.** Waiting plus work can last longer than a CLI waits for one command. In Claude Code a
   Bash command waits up to 10 minutes, and there is running in the background. How this works in Codex and Antigravity
   has to be checked. The answer decides whether the rule "long means in the background" is enough, or a mode is needed
   where `domovoi heavy` returns a number at once and the agent asks for the result later.
2. **Escalation in Codex.** Blender runs outside the sandbox, and now the whole command `domovoi heavy -- blender …` has
   to run outside it. Check that the `approve` mode lets it through just like a direct `blender`.
3. **Windows.** Batch scripts and package manager shims run through `cmd.exe` with quoted arguments. Use an
   executable directly for arguments containing shell metacharacters.
4. **Bypassing the queue.** Personal hooks can only recognize the outer shell command. Managed runs still
   follow the prompt. Check custom build scripts for explicit `--build` use.

## Order of work

1. `heavy.js` and tests: the order, `--exclusive` blocks the queue, a slot is freed without a heartbeat and at the end
   of a run. Check: `npm test`.
2. `cli.js`: `heavy` with starting the program, the heartbeat, the limit and the exit code; the `heavy-*` handler in
   `serve()`. Check: a test with `node -e "setTimeout(()=>{},3000)"` instead of Blender.
3. The `maxHeavy` setting: the API, `docs/api.md`, the site, `work.js`. Check: `cargo test`, `npm test`, `check-types`.
4. Prompts.
5. Display in the tray app.
6. A check by hand: `maxHeavy` 1, two runs with `domovoi heavy -- sleep 30`, the second waits for the first.
