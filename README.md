<div align="center">

<img src="desktop/build/icon.png" width="96" alt="Domovoi icon">

# Domovoi

**Keeps your backlog moving while you are away.**
Domovoi is an issue tracker in the spirit of Linear and a tray app for Windows, macOS and Linux that hands its issues to local coding agents (Claude Code, Codex and Antigravity) and runs them in your project folders.

![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2C252B?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-45-2C252B?style=flat-square&logo=electron)

</div>

## Quick start

To use the hosted tracker, sign in at [domovoi.jourloy.com](https://domovoi.jourloy.com), create a workspace and
[connect the desktop app](#getting-started). To keep the tracker, database and files on your own server, follow the steps below.

### Your own server

Use an x86-64 Linux machine with [Docker and Docker Compose](https://docs.docker.com/engine/install/), Bash, curl
and free ports 80 and 443. For a public server, point your domain and its `files.` subdomain at the server
(for example, `domovoi.example.com` and `files.domovoi.example.com`). For a local trial, use `domovoi.localhost` without DNS.

Run the installer on the server. It downloads the configuration from the latest GitHub Release and starts the matching
Docker images.

```bash
curl -fsSL https://github.com/Jourloy/Domovoi/releases/latest/download/install.sh | bash
```

Enter your site domain without `https://`, provide your email and choose whether to send anonymous statistics.
The installer starts the services in `~/domovoi` and prints the URL and your first password. Open that URL, sign in,
change the password and create a workspace and a project. Keep a private backup of `~/domovoi/.env`.

To check, stop or start the server again, run the corresponding command in `~/domovoi`.

```bash
docker compose ps             # check the services
docker compose stop           # stop them and keep the data
docker compose up -d --wait   # start them again
```

See the [server guide](selfhost/README.md) for invites, backups and updates.

### Run agents on your computer

Install [an agent CLI](#getting-started) on the computer with your projects. Open your workspace on your own server
and click **Download the app** in the sidebar. Install the desktop app for your operating system and open it.

Choose **Use your own server**, enter the full URL printed by the installer (for example, `http://domovoi.localhost`)
and click **Sign in with browser**. Confirm the workspace, select the project folder under **Projects** and enable
the agent in the workspace settings. Move an issue to the agent's status to start the first run.

<div align="center">

<img src="desktop/docs/overview.png" width="860" alt="Domovoi overview: slots for heavy programs, the load of the computer, agents at work and the queue">

</div>

## What it does

| | |
| --- | --- |
| **Works issues** | Each agent has its own status, such as `Claude` or `Codex`, which appears together with the agent. It is shown only in projects where the agent takes issues. An issue in that status is done by that agent, following your rules and the project's `CLAUDE.md` or `AGENTS.md`. |
| **Follows your rules** | Write how agents should work once, in **Settings → Rules**, and every computer gets the same text: the order of work, commits, language. A project can have rules of its own, and a computer notes on its paths and programs. The page shows the text an agent gets. Domovoi never writes into the `AGENTS.md` or `CLAUDE.md` of your projects. |
| **Works as a team** | Choose a lead in **Settings → Team**, for the whole workspace or one project, and add roles for what needs a skill of its own: an artist, a 3D modeler, an animator, a checker, a developer or one you describe yourself. The lead gives issues to roles and does the ones no role fits. While it works, a role can ask another for a part, as a modeler asks the artist for references; you set who may ask whom, how much, and whether you decide each time. |
| **Grooms the backlog** | The agent you choose fills in issues sitting in `Backlog`, says how heavy each is and moves them to `Todo`, where they wait for you to choose an agent. If something is unclear, it asks in a comment instead. A new issue in the `Backlog` of such a project has one field on the site: the agent writes the title and the description. |
| **Answers comments** | Mention an agent or reply in a thread it started, even on a project evaluation report in `Done`. The agent replies in the same thread and resumes its earlier session when available. Your team can talk in its own threads without starting agents or clearing their questions. Comments in `Canceled` and `Duplicate` never start agents. |
| **Takes mentions** | Type `@` in a comment on the site and choose an agent, such as `@Codex`. The first agent you mention takes priority over the thread author. If that agent is unavailable, the app leaves the comment alone. The issue keeps its assignee. |
| **Flags what waits for you** | When an agent asks you something, the site moves the issue to a highlighted group of its own, **Waiting for your answer**, at the top of the list and the board; its status stays the same. Domovoi does the same when an agent fails on an issue twice in a row, and then leaves the issue alone until you reply to it or change it. The issue goes back to its place when you reply, move it to another status or press **No answer needed**, or when the next run on it starts. |
| **Attaches files** | Agents put screenshots, recordings, logs and any other files up to 500 MB into an issue's description or a comment (`domovoi comment DOM-12 --file - --attach after.png`). The site shows pictures, videos and sounds in the text and offers the rest to download. Deleting an issue deletes its files from the storage. |
| **Makes videos** | A project can have a video workflow: idea, brief, brief check, production, review, translations and texts, publication. You choose who answers for each stage on the project's page, switch off the stages you do not need, and give a stage instructions and files to follow. Agents write the brief, can check it for you, then shoot, edit and upload the video; you watch it, accept it or send it back with remarks tied to a second. Once you have accepted it, choose the languages: an agent translates the voice, captions and everything on screen, uploads a version in each language and writes the titles and descriptions for every platform. The site keeps every version and a calendar of publications. Publishing is by hand for now: download the file, copy the texts and mark the post as out, or give your agent the name of the file, which the site shows next to it. |
| **Makes 3D models** | You describe a model on the site in one field, and the agents give it a title. Codex or Antigravity (Gemini) draws its references: key art, an orthographic model sheet, details, and a card with sizes, materials and animations. Once you accept them, the 3D modeler of the team builds the model in Blender and shows a 360° turntable, the basic animations and pictures. Send either back with remarks, or accept the model and the same agent saves it in the project's repository; a decision made by mistake can be taken back. Who does what is set in **Settings → Team**: the lead writes your words up as a brief and, if there are several modelers, splits the model into parts for them, and a checker scores the model before you see it. Without some of the roles the way is shorter, and the scheme on that page shows what it costs. For a set of assets the artist first draws the common style, you accept it and say how many assets there are, and then artists and modelers make each of them side by side. Parts run at the same time as far as your limits on parallel work allow. The agent needs [Blender](https://www.blender.org) on the computer with the app. Codex starts it outside its sandbox, so leave its permission mode on the site at **Sandbox, leaving it is checked**: with **Write in the project folder** Blender cannot run. |
| **Draws references** | Open **References** in a project and press **New reference** to get only the pictures. Say what to draw in one field: the agent gives the reference its title. The artist of the team draws them, or an agent you choose for this one. Once you accept them you can stop there, or press **Turn into** and make the same item an issue, a 3D model, a set of assets or an animation. It keeps its number, files and discussion, so the agent sees the pictures together with what you ask for. |
| **Evaluates work** | Each criterion gets its own agent session, a score out of 10 and a short explanation. Models always use seven criteria, video briefs five and project builds six. Every score must exceed 8 to pass. To assess an existing project, choose **Evaluate project** on its page. With an empty description the whole project goes through seven fixed criteria, and its page compares the result with the previous one. Describe a specific area, and the evaluator picks three to eight checks for it. It posts one report in the issue and closes it without changing the project. |
| **Measures projects** | Choose **Measure project** on a project's page or set a schedule. The agent runs a script with one fixed scenario, kept in the project's repository, and takes the metrics of the project's type: frame rate, frame time, memory, loading and build size for games, Web Vitals, JavaScript size and build time for sites, start, memory and scrolling for apps. No other run starts on the computer meanwhile. The site keeps the numbers and shows what got better or worse; when something got worse, the agent looks for the commit behind it and has to prove it with numbers. |
| **Releases a project with one button** | Put the build and upload commands of each platform into `.domovoi/release.json` in the project's repository and press **Release** on its page "Releases". Every computer with the project's folder builds its own platforms from the same commit, in a separate folder, and the site shows how far each one is. No agent takes part. A computer asks its owner before new commands run there for the first time. A platform that failed can be tried again alone, or its log can go into an issue. See [`docs/releases.md`](docs/releases.md). |
| **Hands you builds to try** | Choose a status, such as **In Review**, and put the build commands into `.domovoi/build.json` in the project's repository. When an issue gets there, a computer with the right system builds the newest commit, and the result goes straight to the computers you chose over the local network, not through the server: agents work on a Windows computer, and the game turns up on your MacBook with a notification that opens it. An interrupted transfer goes on from where it stopped. See [`docs/test-builds.md`](docs/test-builds.md). |
| **Makes matching 3D assets** | Choose **Asset set** under **3D models** and describe the idea. When you approve the shared style sheet, choose 1 to 12 objects and list any you need, one per line. The artist fills the remaining places. The project's modeller runs a separate session per object, using the same sheet and style guide under your usual parallel work limits. Review, revise and accept each asset independently. Choose **Create variant** in a finished set to get the same objects in another look: describe it and approve the new sheet, and every model is made again at once. |
| **Follows your games** | A project can be a game, an app or a site, and a game has platforms. For Steam and Roblox the site keeps daily statistics: players, reviews, visits. With the developer's key it adds wishlists, sales and revenue on Steam, the audience, revenue and retention on Roblox. |
| **Takes orders from your services** | Connect a service of your own to a project: it sends an order, an agent does it on your computer and the result goes back to the service. What to do with an order is in a small Node.js handler you put into the app's folder, so nothing in Domovoi has to change. See [`docs/integrations.md`](docs/integrations.md). |
| **Runs Telegram channels** | Connect your own bots in **Settings → Channels** by their tokens; a bot finds the channels and groups where you make it an admin. Ask for a post in an issue: the agent writes the text, makes or picks the pictures, adds a poll or link buttons and sends the post to you for review. Accept it and it goes out at once or at the time you set, to one channel or several. Let an agent publish without review for a whole project or for one post. Edit a published post and the messages change in Telegram, or take it off the channels. |
| **Remembers who you wrote to** | Contacts hold the email and social networks of the people you tell about your projects. Conversations hold what was sent, when, its status and the whole thread of answers, by email or in any network. You and your agents both keep them: an agent can prepare a draft, you send it yourself and mark it as sent. Domovoi sends nothing on its own. |
| **Repeats issues** | Set an issue to come back every few days, weeks or months, such as updating dependencies every week or reading Steam reviews on Mondays. The site creates it in the status and for the assignee you chose, so an agent can pick it up. While the last one is still open, no new one is added. |
| **Keeps a queue** | Issues waiting for an agent are listed in the order they will be taken. Drag them to change the order, or start one now, past the pause and the limits. Computers that share a project take issues from one queue: whichever is free takes the next one, and it leaves the queue for the others. Research and references load neither the computer nor the project, so up to five of them run next to the other work, outside the limits on parallel work. |
| **Follows chains** | Say on the site which issues an issue waits for, and no agent starts on it until each of them is completed or canceled. Line up a chain in the evening and the agents go through it overnight, provided the team has a checker that completes them without you. |
| **Spares the computer** | Game engines, Blender and builds take slots for heavy programs and wait for free ones: the agent asks for one slot for Blender, two for Unreal Engine. You set the number of slots on the site or let it follow the computer: the app works it out from the cores and the memory, and lowers it while your own programs keep the memory, the CPU or the GPU busy. An agent says how heavy an issue is as it grooms it, or checks that before the work if nobody has, and light issues go on while other runs wait for a slot. Turn on **Keep some memory free** in **Settings → Computers → Run limits**, and nothing new starts while the computer is short of memory. The overview shows which slots are taken, by which program and issue, next to the load of the CPU, GPU and memory. |
| **Waits out limits** | When Claude, Codex or Antigravity refuses a run because its subscription limit is used up, the app stops that agent until the limit resets and shows when it is back. The issue gets no comment, the run does not count towards the daily cap, and the agent then goes on in the same session. On the site you can choose another agent to take its issues meanwhile; replies, videos, 3D models and builds wait for their own agent. |
| **Speaks your language** | The site and the app are in English, Russian, Spanish, Brazilian Portuguese, Simplified Chinese, German and French. They follow your browser and your computer, and you can choose another one in the settings. Agents write in the language of the issue. |
| **Shows its work** | Live agent logs, run history, and time and token statistics per project, agent and kind of work. |

Each agent is a member of your workspace on the Domovoi site, with its own name. Comments posted by agents are ignored, so agents never answer themselves.

## How it works

```mermaid
flowchart LR
    L[(Domovoi site)] -- changes --> D[Domovoi tray app]
    D -- issues in parallel --> A[Claude Code / Codex / Antigravity]
    A -- edits, commits --> P[Project folder]
    A -- domovoi command --> D
    D -- comments, statuses --> L
```

Agents read issues, comment and change statuses with the `domovoi` command, which the app puts on the `PATH` of each run. The app carries the command out itself, so agents never see a key and their runs need no MCP server.

The site tells Domovoi of every change, so an agent starts within seconds of an issue landing in its status, a mention or a reply to its thread. An issue you stop by hand is left alone for a minute, so you can move it. When an agent has been at it for too long, **Wrap up** has it finish what it has begun, hand it in and say what is left. Domovoi runs a configurable number of issues in parallel, several from one project included, with a daily cap on runs. Closing the window hides it to the tray; the app starts when you sign in and installs updates while no agent is working.

### In your own sessions

To share the computer's [heavy slots and build locks](docs/heavy-queue.md#personal-sessions) on macOS, Windows or Linux,
open **Settings → Local agents** in the tray app. Click **Connect** for each local client you use. Review the hook in
**Codex → Settings → Hooks** or `/hooks` in Codex CLI, then start fresh sessions. Keep Domovoi running.
Recognized builds, tests and renders join the same queue as Domovoi issues, even outside tracked projects.
Only one build runs in a Git checkout at a time. Separate worktrees can build together. For custom build scripts,
use the command shown in Settings. **Disconnect** removes the hook. The queue works without MCP or a site account.

Your own Claude Code, Codex and Antigravity sessions can do everything the agents do: take an issue, move it, comment, keep videos, 3D models, contacts and conversations. The app runs an MCP server for them on this computer. There is no token to set up: the address names the agent, and the app acts under that agent's name. Run the command of your CLI once:

```bash
claude mcp add --scope user --transport http domovoi http://127.0.0.1:13036/claude
codex mcp add domovoi --url http://127.0.0.1:13036/codex
agy mcp add domovoi http://127.0.0.1:13036/antigravity
```

Then ask in the chat: "Take DOM-12 from Domovoi". The app has to be running and signed in, with that agent connected. Without a token, any program on this computer can use the server; web pages and other computers cannot.

### For your AI assistant

Claude, ChatGPT and other assistants can work with your projects too: write issues, blog articles and Telegram posts, keep clients and the correspondence with them. They never take issues to do.

An assistant in a browser connects without installing anything. Copy the address from **Settings → Assistants**, `https://<your site>/mcp`, and add it as a custom connector: in Claude under **Customize → Connectors**, in ChatGPT under **Plugins → + → Add custom MCP server** with OAuth. A page of Domovoi opens, where you sign in and choose the projects and whether the assistant may change anything. Programs that support remote MCP servers with OAuth connect the same way:

```bash
claude mcp add --transport http domovoi https://domovoi.jourloy.com/mcp
```

An assistant with a computer of its own, such as a ChatGPT dot, gets a small app for Linux and macOS with an MCP server and nothing else.

1. On the site open **Settings → Assistants**, click **Invite an assistant** and choose the projects it may see.
2. Click **Copy prompt** and send it to the assistant. It installs the app, connects with the one-time invite from the prompt and adds the MCP server `http://127.0.0.1:13037/mcp`.

The same prompt without an invite is next to the downloads of the app: then the assistant asks you for one. The app updates by itself; `~/.domovoi-assistant/domovoi-assistant updates off` turns that off. You can change the projects or disconnect the assistant on the same page at any time.

### Documentation for AI agents

[domovoi.jourloy.com/llms.txt](https://domovoi.jourloy.com/llms.txt) tells an AI agent how to work with Domovoi: how to connect, what every tool takes, what starts agents and the whole API. Give it the address when it does not know where to begin. Your own server has the same at `/llms.txt`.

## Game assets and spending limits

Use **Settings → Services** on the site. The API needs `SECRETS_KEY` and, for Tripo and Meshy,
`TRIPO_REDIRECT_URI=https://domovoi.jourloy.com/tripo/callback` and
`MESHY_REDIRECT_URI=http://127.0.0.1:13036/meshy/callback` (use your own site origin for Tripo).
Meshy registers clients only with an address on the computer: its sign-in returns to the app's local server, which sends
the browser on to the site, so sign in to Meshy on a computer where the app runs with its local MCP on port 13036.
Connect dedicated ElevenLabs or Gemini keys, enter a Scenario API key and secret, or sign in to
[Tripo Studio](https://www.tripo3d.ai/product-doc/studio/mcp/mcp-guide) or [Meshy](https://docs.meshy.ai/en/api/remote-mcp)
(the Meshy MCP server needs a paid plan).
Choose the agents and start with a small allowance. Keep provider credentials and direct paid MCP connections
out of agent environments. The local MCP addresses above work for any process on this computer under the
agent named in the URL. Use a trusted machine.

- ElevenLabs can speak a line with a voice ID or make a sound effect. Gemini can write, translate and draw.
- Meshy can generate, remesh, texture, rig and animate a model and make a motion from text. Pass references
  by HTTPS address. Call `meshy_download_model` once the task is done to get a local file. Prepare a dataset
  in Scenario, run `scenario_train`,
  then use `scenario_generate` with a compatible base model and the trained style.
- For Tripo mesh editing, reconnect older accounts to grant `asset:edit`. For a Tripo model from text, allow two attempts for generation and export. Add one for uploading a local
  reference. Looking up a task and downloading an existing export do not count. Ask for one asset at a time.
- The allowance counts attempts, including failures, across all projects and agents. It never renews.
  For one more attempt after five, change the total to six. Zero stops spending. Check actual costs and
  set limits at the provider as well. Separate workspaces and direct connections have separate counters.
- Set a cumulative budget and per-project, per-issue and per-call ceilings. They default to zero, including
  on upgrade. The server protects 20% of that budget. Gemini uses US cents, Scenario uses CU, the others
  use provider credits. With limits only Meshy also checks live funds, through its free `get_balance` tool. A reservation is an estimate and stays on the
  ledger after errors and disconnects.
- **No limits** turns all of that off: agents spend while the account has credits. Meshy and ElevenLabs tell their balance:
  the site shows it, and an operation it does not cover is not sent. The others refuse by themselves, so set limits there.
- Say in **What to make with it** what the service is for, such as characters. Agents make that with it and everything else
  in Blender. When the credits are not enough, they work in Blender too.
- Pass the issue ID and `preview: true` to estimate first (`domovoi_issue` and `domovoi_preview` on native
  Tripo and Meshy tools, `--preview` in the CLI). The chosen agents spend within these limits without asking.

Connect your own sessions with the commands above. Headless Claude and Codex get a temporary MCP endpoint
for game tools only. For native tools in headless Antigravity, run the `agy mcp add domovoi` command above
once. Start a new session after connecting Tripo or Meshy to pick up their native tool schemas. The `domovoi` command
also works without client MCP configuration in automated runs. Use `domovoi services` for the allowance and
`domovoi tripo` or `domovoi meshy` for the live schemas. For a local reference use `domovoi tripo-upload --attach PATH` so the
sandbox controls file access. Copy or attach the output before the run ends. See [the API contract](docs/api.md#agent-services).

## Getting started

1. **Install Domovoi.** Download it from [domovoi.jourloy.com](https://domovoi.jourloy.com): the `.exe` installer for Windows, the `.dmg` for macOS, the `.AppImage` for Linux. The macOS build is not notarized: on first launch, open it with right-click → **Open**, or run `xattr -cr /Applications/Domovoi.app`.
2. **Install the agents you want.**

   | Agent | CLI |
   | --- | --- |
   | Claude Code | `claude` |
   | Codex | `codex` (`npm i -g @openai/codex`) |
   | Antigravity | `agy` |

   On macOS and Linux Domovoi finds each CLI on your login shell's `PATH` (or in `~/.local/bin`); you can point it at another path on the app's **Agents** page.

3. **Sign in.** Press **Sign in with browser**: [domovoi.jourloy.com](https://domovoi.jourloy.com) opens in your browser, where you choose the workspace and confirm. Only an owner of the workspace can do that. The site adds an agent for each CLI installed on your computer (or takes the one with the same name) and gives the app their keys. The app encrypts them with the system keystore (DPAPI on Windows, Keychain on macOS, the secret service on Linux) and never shows them. Signing out revokes them.
4. **Choose project folders** on the app's **Projects** page. A project without a folder runs in your home directory, which suits computer tasks that have no repository. A project that agents create from the site is the exception: they start only once you choose its folder. The site marks such projects in **Settings → Projects**.
5. **Set up the agents on the site**, in the workspace's settings (the app's **Settings on the site** button opens them). On **Team** choose which agents take issues, with what model, reasoning level and permission mode, who leads and which roles there are. On **Projects** choose where they may work, on **Computers** how much they do at once. The lead writes up the backlog and moves issues to `Todo`. Nobody takes them from there: move an issue to the status of an agent, and it starts. Finished work comes to `In Review`, to the checker of the team or to you.

The app keeps only what belongs to the computer: your sign-in, folders, paths to the CLIs, sounds, start at sign-in and updates. It follows the site's settings within seconds and tells the site whether the computer is online, which agents are ready and what they are working on. Permission modes that run commands without checks can be switched on from the site too, with no confirmation in the app, so anyone who owns the workspace can do it. A workspace has one set of settings for all its computers.

**Several computers.** Install the app on each, for example a MacBook and a Windows PC, and sign in to the same workspace. The site shows each with its system and name, which an owner can change, and in **Settings → Projects** you choose which computer takes which project. Projects you have not given to any go to the main computer. A project waits while its computer is off: no other takes it over. The limits on runs count on each computer separately.

**Main branch on the server.** In **Settings → Projects** an owner can have a project finish its work in the main branch of the `origin` server. Agents then start from its newest commit and push there, and an issue moves on, or an accepted 3D model counts as saved, only once its commits have arrived. It is off by default, since a push to main may release a project.

**A copy on another computer.** Say agents make a game on the PC, and you play it on the MacBook. On the MacBook choose the project's folder on the app's **Projects** page, a clone of the same repository, and turn on **Keep this copy up to date**. The app looks at the server of the folder's branch after each change in the workspace, at most once a minute, brings the folder forward with `git merge --ff-only` and runs your **Build command** in it (`cmd` on Windows, `sh` elsewhere). Without a command it only updates the files.

- Agents have to push `main`: say so in the project's `AGENTS.md` or `CLAUDE.md`. Work merged only on their computer does not come.
- While Unreal Editor is open, the copy waits: the editor keeps the project's files open. It is updated within a minute or so after you close it.
- Your own changes stay. If they are in the way of the new commits, or both sides have commits of their own, nothing is touched, and the app shows a notification.
- A commit that did not build is not built again until a new one comes or you press **Update now**. **Build log** shows what went wrong.

For an Unreal project on a Mac the command is

```bash
"/Users/Shared/Epic Games/UE_5.9/Engine/Build/BatchFiles/Mac/Build.sh" GameEditor Mac Development "-Project=$PWD/Game.uproject" -WaitMutex
```

Up to version 0.4 all of these settings lived in the app. The first start of the new version brings them to the site.

Agents comment in the language the issue is written in.

Versions before the switch to the Domovoi site worked with Linear. Their Linear credentials are dropped on the first save, and the runner's state starts afresh once you sign in: sessions and issue owners from Linear do not carry over, nor do the issues themselves. Folders of projects the site does not have are dropped.

Settings, state, run history (`runs.jsonl`) and run logs live in `%APPDATA%\Domovoi` on Windows, `~/Library/Application Support/Domovoi` on macOS and `~/.config/Domovoi` on Linux.

A run log is deleted two weeks after the last run on its issue, and pictures an agent looked at are left out of it. The history stays: for each run it has the tokens the agent sent (`input`), read from the cache (`cached`) and wrote (`output`), and how long the run waited for heavy slots (`waitedMs`). The site gets the sum of the tokens.

## Development

The tray app lives in `desktop/`:

```bash
cd desktop
npm install
npm start          # run from source
npm test           # check the MCP server
DOMOVOI_SITE=http://localhost:3036 npm start   # the same against a local site
npm run dist       # build the Windows, macOS and Linux installers into dist/ (on a Mac)
npm run release    # build them into a draft release on GitHub
```

To release, bump `version` in `desktop/package.json`, commit, push and run `npm run release` on a Mac, then `selfhost/release.sh` (they need `gh`, the second one also `docker login ghcr.io`). The first puts the installers with the `latest*.yml` manifests and the app for AI assistants (`desktop/scripts/assistant.sh`) into a draft [release on GitHub](https://github.com/Jourloy/Domovoi/releases), the second adds the images and the files of the installation and publishes it. Installed copies update from there, and the site takes its download links from the same manifests. Copies up to 0.7.15 look in the old place: `desktop/scripts/bridge.sh` sends them to GitHub.

The storage bucket keeps the files of videos under `videos/` and the files of issues under `attachments/`. Browsers and the tray app send them there directly by signed links, so `MINIO_ENDPOINT` has to be the storage's public address, and the storage has to allow `GET` and `PUT` from the site's origin (`MINIO_API_CORS_ALLOW_ORIGIN` in MinIO, one setting for the whole server). Without the CORS setting videos still play and agents still upload; only uploading from a browser fails.

## Site

The site (Next.js) lives in `frontend/`, see [`frontend/README.md`](frontend/README.md):

```bash
cd frontend
npm ci
cp .env.example .env.local   # already points at the local API
npm run dev                  # http://localhost:3036
```

Checks: `npm run lint`, `npm run check-types`, `npm test` and `npm run build`.

## Backend

The issue tracker API (Rust, axum, PostgreSQL) lives in `backend/`; its contract is [`docs/api.md`](docs/api.md). People sign in with an email and a password, agents use `dmv_` API keys, and the same keys work with the MCP server at `/api/v1/mcp`, which is there for other programs: the tray app does not use it. To run it locally:

```bash
docker compose up -d db                      # PostgreSQL on 127.0.0.1:55449
cp backend/.env.example backend/.env         # already points at it
cd backend
cargo run -- account you@example.com         # makes the admin and prints the password
cargo run                                    # API on :8099, migrations run at start
```

The first account is the admin, whose settings have the server in them; the others come by an invite to a workspace. Checks: `cargo fmt --check && cargo clippy --all-targets && cargo test` in `backend/`; set `DATABASE_DSN_TEST` to the local database to also run the end-to-end test. Stop the processes and run `docker compose down` when you are done.

To write to people in Telegram when an issue waits for their decision, set `TELEGRAM_BOT_TOKEN` (from BotFather) and `SITE_URL`, the public address of the site. The API reads the bot's updates itself, so the bot must have no webhook and no other program reading them. People connect it in **Settings → Profile**.

What the plans cost and limit is set in `backend/src/billing.rs` and described in "Plans and payment" of [`docs/api.md`](docs/api.md). On your own server there are no limits and nothing to pay for.

Posts to Telegram go out through the service in `telegram/`: a separate container next to the API with the same
`DATABASE_DSN`, `SECRETS_KEY` and `MINIO_*`, built from the repository root (`docker build -f telegram/Dockerfile .`).
Run one instance: Telegram gives a bot's updates to one reader only. Locally: `cd telegram && cargo run` with the same
`backend/.env`; `TELEGRAM_API` points it at a fake Bot API for tests. Checks: `cargo fmt --check && cargo clippy
--all-targets && cargo test` in `telegram/`.

The statistics of games need nothing to work with open data. To let people save their Steam and Roblox keys, set `SECRETS_KEY` (`openssl rand -base64 32`): keys are stored encrypted with it, and after a change of it they have to be entered again.

## License

Copyright © 2026 Jourloy.

Domovoi is licensed under the [MIT License](LICENSE.md).
Third-party components retain their own licenses.

Before you open a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md).
