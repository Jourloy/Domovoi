# Domovoi frontend

An issue tracker for people and agents: workspaces with members, shared statuses and a key for issue numbers (`DOM-12`),
projects, labels, sub-issues, discussions and agents with keys of their own. Next.js, TypeScript, `@jourloy/00` (the
`ui` layer), styled by the 00 design system. The backend, the agents' tray app and the API contract are in the root of
the repository (`backend/`, `desktop/`, `docs/api.md`).

From the `frontend/` folder:

```sh
npm ci
cp .env.example .env.local
npm run dev
npm run lint
npm run check-types
npm test
npm run build
```

The local port is 3036. The site needs only the Domovoi API and PostgreSQL; how to run them locally is described in the
project's README. Stop the dev server when you are done checking.

## Languages

Every page has its language first in the address: `/en/login`, `/ru/w/acme/issues`, `/pt-BR`. There are `en`, `ru`, `es`, `pt-BR`,
`zh`, `de` and `fr` (`lib/language/list.ts`). An address without a language is redirected to the one read last (the cookie
`domovoi_language`), otherwise to the language of the browser, otherwise to English (`proxy.ts`).

The English text is written in the code and is the key of its translations in `locales/`:

```tsx
t("Delete {n} issue?|Delete {n} issues?", {n}); // the forms for a number, as many as the language has
rich("See the <a>guide</a>.", {a: text => <Link href="/guide">{text}</Link>});
```

After changing texts run `npm run texts`: it adds the new ones to every language with an empty translation and removes the ones no
longer used. `npm test` checks that nothing is left empty and that values, elements and forms are in place.
`npm run texts -- list` prints the texts with the places they are used in. Messages of the API are translated by the same files.

A page loads only the texts of its own language. To add a language, extend `lib/language/list.ts` and `translate.ts`, add its file
to `locales/`, to `translated` in `scripts/texts.mjs` and a component to `components/languages/`.

## Documentation for AI agents

`public/llms.txt` and `public/docs/` tell AI agents how to work with Domovoi: the connector, the apps, the API. Every server gives
them out at `/llms.txt` and `/docs/…`, in English only. The guides are written by hand. `public/docs/tools/` and `public/docs/api/` are
made from the lists of tools in `backend/` and `desktop/` and from `docs/api.md` of the repository: run `npm run guides` after
changing those. `npm test` checks that they match and that no link is broken.

## Design system

The site builds from a committed copy of `@jourloy/00` in `packages/00`.
Make shared changes in the sibling `design-system` repository. To compare and update
the copy from the `frontend/` folder, run these commands.

```sh
node ../../design-system/scripts/sync.mjs . --check
node ../../design-system/scripts/sync.mjs .
npm ci
npm run build
```

The check exits with status 1 when the copy differs. Review and commit the update in Domovoi.

## Configuration

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | The public origin of the site: requests that change something are accepted from it |
| `BACKEND_URL` | The address of the Domovoi API as the server sees it, locally `http://localhost:8099` |
| `DOMOVOI_VERSION` | The version of the app that the site offers for download; without it, the latest one |
| `AUTH_BACKEND_HOST`, `AUTH_PUBLIC_URL`, `AUTH_PROJECT_CODE` | Not needed on your own server. They switch on the sign-in service of the hosted site, and only then there are the landing page at `/`, plans and sign-in through Google, Apple or Telegram |

All variables are read when the server starts; nothing is set at build time. Installing on your own server is described
in `selfhost/README.md`, and the image of the site is the same. The sign-in form is `components/password-sign-in.tsx`;
changing the password and the statistics for Domovoi are on the "Profile" and "Server" pages of the settings. The hosted
site sums up the servers of other people on the "Self-hosted servers" tab of `/admin`.

## Analysis of markets, ideas and decisions

The "Analysis" section (`/w/{slug}/analysis`) opens one list: first the analyses in progress, then the unfinished ones
(the agent failed after two attempts) and the finished reports. Press "New analysis" to open the wizard
(`/w/{slug}/analysis/new`). For an analysis of a market or an idea, choose the type of product; for a decision review,
choose a project. Fill in the request and press "Start analysis". You can go back to earlier steps by their names at the
top of the page.

Each large text field holds up to 20,000 characters. If you paste more, the site keeps the text in the form and shows
how many characters to remove before the start. A request can have up to 10 files of any format attached, each up to 500
MB. Choose files with the "Attach files" button, drag them onto the form or paste them from the clipboard. Attachments
can be downloaded from the report page. Whether a particular format can be read depends on the agent. Files need the
storage, an API with the migration `0051_analysis_attachments.sql` and a Domovoi app that supports attachments in
analyses.

For a "Market analysis" it is enough to name a field, such as "Indie games". To narrow the search, give a platform
(Steam, for example) and details (genre, audience, region or price). The agents compare supply and demand, study
reviews, and suggest niches and ways to test demand. The report shows how many products they managed to study. For games
with a link to the Steam store, the app asks Steam for the current number of players and sample reviews.

The summary shows the share of reviews that praise each quality. One review may praise several qualities. When there are
comparable activity figures, the chart next to it compares up to five products. In the full report, press a row to open
examples with links. Once all six qualities are confirmed, a radar chart appears next to the list.

For an "Idea analysis", enter a name and the idea. You can also describe the audience, the market and the constraints.
The site suggests a domain base from the name, and you can change it. To skip the domain check, clear the "Domain name" field. The name and the keywords go into search queries.

To estimate profit in an analysis of an idea or a market, give the price, currency, sales volume and costs in the
details. For the first 12 months after launch the site shows three sales scenarios, revenue, costs, profit before tax
and the break-even point. In a market analysis the estimate covers one niche. Expand "How the scenarios are calculated"
to check the assumptions and sources. If neither the request nor the sources have a price, a budget or a sales plan, the
agent makes a reasoned assumption, and the site marks such numbers. Reports from earlier versions of the app may have no
estimate.

In an idea analysis the site shows how close each competitor is: whether the audience, the problem, the solution and the
price match (for games: the audience, genre, mechanics and price). The most similar come first. Press a row to see what
you have in common, the competitor's weak spot and a link to the source. Reports from earlier versions of the app do not
rate closeness.

In a "Decision analysis", describe the change you are considering. For example, should you keep one map for all matches if
the world is now generated from a new seed every time? You can also describe how things work now and what matters in the
choice. The agents get the description and the parameters of the project as they are at the start. They do not read the
project's files. To look for similar solutions, the prompt allows only general queries.

In the first run the agent clarifies the problem and looks for examples; in the second it compares the pros, cons, costs
and consequences of both options for different users. In the third it recommends leaving things as they are, making the
change or testing the hypothesis first. The report has an argument against the recommendation, the limits of the data, a
plan for testing, and the conditions under which to adopt the change or give it up.

All three reports open on the "For people" tab. It has the conclusions and the first step. Press a row of a chart or an
option to see the details. The "For AI" tab shows the whole report with its sources. The "Download Markdown" button on
both tabs saves the full report and the original request to a `.md` file. Attachments are downloaded separately.

A decision review needs an API with the migration `0049_decision_analyses.sql` and a Domovoi app that supports this
mode. Turn on at least one installed agent in "Settings → Team". In all three modes the project folder may stay unset.
If the app is off or work is paused, the request waits in the queue. You can close the tab.

A report takes three runs, counted in the overall limits. If a stage fails, the app repeats it once. In an idea analysis
the agent checks the name in the first session. If a domain base is given, the app queries the domain registries. The
second session is about demand and competitors. The third brings the results together and suggests ways to test the
idea. To search, the agent needs web search. The report says where data is lacking.

Reports are visible to the members of the workspace. Each has its own address, `/w/{slug}/analysis/{id}`. While the
agent works, the page shows what it is doing and the current stage. When it is done, the report opens by itself. The
"New analysis from this one" button opens the wizard with the original data. Choose attachments for the new report
again. It becomes a separate entry once you send it. Building a project and discussing it with the analyst go on
independently.

On the report page, press "Delete report" and confirm. The request, the results, the attachments and the records of runs
are deleted for all members of the workspace. At the next sync, Domovoi on the computer stops an unfinished analysis and
deletes its local logs. Projects made from it and other reports stay.

## References

If you need only pictures, open the "References" section of a project (`/w/{slug}/references`). The "Set up agent"
button sets who draws, on which AI model, and by which instructions and files. The stages of 3D models are not needed
for that: they have an artist of their own. Then press "New reference" and describe what to draw. An accepted reference
can stay as it is.

To carry on from it, press "Turn into" and choose an issue, a 3D model, an asset set or an animation. The number, files
and discussion stay, and the agent sees the pictures together with your request. A reference can be turned only once.
For a model, a set or an animation, the stages must be set up in the "3D models" section.

The list is `components/references.tsx`, the agent dialog is `components/reference-agent.tsx`. The page of a reference
(`/w/{slug}/reference/<KEY-N>`) and the page of a model are one component, `components/model-view.tsx`: at the other's
address it opens the right section. This needs an API with the migration `0085_reference_agent.sql`; update it before
the site.

## Archive

The "Archive" section in the menu (`/w/{slug}/archive`) shows the projects, issues and analysis reports that were put
away, and the day each of them will be deleted for good together with its files. The "Restore" button brings them back.

- Done and canceled issues, saved 3D models, issues that launch projects and finished reports go to the archive by
  themselves after 7 days. Videos go only together with their project.
- The models of a set go once the whole set is ready, and come back together with it.
- A project is archived by a person: "More → Archive" on the project page. Its issues are hidden with it, and agents
  stop working on it. The project's name stays taken.
- Everything in the archive is deleted after 30 days. Domovoi does not touch the project folder on the computer.

An owner changes the terms in "Settings → General → Archive": from 1 to 30 days before the archive, from 1 to 180 in
it. The API checks them once an hour. This needs an API with the migration `0073_archive.sql`; update it before the
site.

## Recurring issues

1. In the "New issue" dialog press "Does not repeat" and choose to repeat by days, weeks or months. The "New recurring
   issue" button in the "Recurring issues" section (`/w/{slug}/recurring`) opens the same dialog.
2. Set the interval, the start date and, for weeks, the days. To have an agent take the issue, choose its status.
3. Press "Create recurring issue". If the first day is today, the issue appears at once.

New issues appear at the start of the day in the time zone of the person who set up the repeat. While the previous issue
is open, no new one is created: the next appears on the nearest scheduled day after it is closed. A recurring issue
cannot have files attached.

In the "Recurring issues" section, press a name to change it. The changes apply to the issues that follow. You can also
pause or delete it there; the issues already created stay. This needs an API with the migration `0059_recurrences.sql`.

## Measurements

The "Measurements" section (`/w/{slug}/measurements`) shows how the speed, memory and size of projects change.

1. On the project page, open "…" and choose "Measure project". The project needs a type (game, website or app) and an
   agent that is turned on.
2. The agent runs a script with a fixed scenario and saves the numbers. The first time, it writes this script and leaves
   it in the project's repository. While a measurement is going on, the app starts no other runs on this computer.
3. From the second measurement on you see what got better and what got worse. If something got worse, the agent finds
   the commit where it started and confirms it with numbers from before and after.

The list of metrics is fixed for each project type, so measurements can be compared. They are compared within a series:
one scenario on one computer. Any measurement can be made the baseline, the last release for example, to follow the
changes since then.

The "Turn on schedule" button on the project's measurements page repeats them by days, weeks or months. While the
schedule is on, the bot writes in Telegram when something gets worse. The numbers stay in the project even if the issues
are deleted.

This needs an API with the migration `0076_measurements.sql` and an updated app: earlier versions do not see
measurements.

## Telegram notifications

1. Open "Settings → Profile" and press "Connect Telegram". The Domovoi bot opens.
2. Press Start in the bot. The setting on the site turns on by itself; it does not matter how you sign in to the site.

The bot writes when a person has to decide: answer an agent, allow a paid request, review a video, a 3D model or a
project. Questions go to all members of the workspace, paid requests to its owners, and stages to whoever is responsible
for them. If nobody is responsible for a stage, everyone gets the message. When the agents finish a project, its author
gets a link to the issue with the result. The "Send notifications" switch stops the messages, and the "Disconnect"
button removes the connection.

Without a bot on the server, the profile has no such section. This needs an API with the migration `0072_telegram.sql`
and the variables `TELEGRAM_BOT_TOKEN` and `SITE_URL`.

## Plans

The plan is in "Settings → Plan" (`/w/{slug}/settings?tab=plan`). It shows how much is used, and lets you move to a
larger plan or turn off renewal. A plan belongs to a person and covers all workspaces they created. The site gets prices
and limits from the API and has no numbers of its own.

Payment is only on the hosted site and happens on a page outside it. After it the site asks the API for the plan every
few seconds until the payment is confirmed. This needs an API with the migration `0101_payments.sql`: deploy it before
the site.

## Agent services

1. Update the API, the site and the tray app. On the API server set `SECRETS_KEY`,
   `TRIPO_REDIRECT_URI=<APP_ORIGIN>/tripo/callback` and `MESHY_REDIRECT_URI=http://127.0.0.1:13036/meshy/callback`. Keep
   the previous `SECRETS_KEY` if there is one.
2. In "Settings → Services" an owner enters separate keys for ElevenLabs and Gemini. Scenario needs an API key and
   secret. To let Domovoi check ElevenLabs, give the key the right to read subscription details. For Tripo Studio and
   Meshy, press "Sign in to Tripo" or "Sign in to Meshy" and confirm access in the browser. The site opens the "Limits"
   step. Meshy's MCP server works only on a paid plan. After sign-in Meshy can return only to an address of the
   computer, so this goes through the Domovoi app: sign in to Meshy on a computer where the app is running and the local
   MCP is on at port 13036. Connecting Meshy by an API key no longer works: after the update, sign in to Meshy and set
   the limits again. If you connected Tripo before model editing appeared, disconnect it and sign in again to grant the
   `asset:edit` right.
3. Set the number of runs and the spending limits, choose the agents and press "Save and check". After that agents use
   the service by themselves, without a separate permission for each run. The "Example for one run" button fills in the
   fields with enough for one operation. For a service that is already connected, press "Check access". Checking
   again does not change the settings and spends no runs or credits.
4. For your own sessions, connect the local MCP by the tray app's instructions. Native tools in background sessions of
   Antigravity need it too. Claude Code and Codex get a temporary address automatically when an issue starts. The
   `domovoi` command is available to all three in background sessions.

The check compares the limits, the agents' access and the service's answer. For Tripo and Meshy, Domovoi asks for the
list of MCP tools, and for Meshy for the balance too; for Gemini, for the description of a text model; for ElevenLabs,
for the subscription details; for Scenario, for the account data. For Tripo and Meshy the site also shows whether the
limits are enough for one model in a project and an issue with nothing spent yet. The cost of a particular operation and
what is left for the issue are available through `preview`. To check the connection of a local client, ask the agent in
a new session to call `get_services` and show the tools.

If the Tripo account belongs to someone else, press "Invite by link" next to Tripo in "Settings → Services". Copy the
link and send it to the owner of the account in person. They have 10 minutes from the moment the link is created to sign
in to Tripo and confirm access in the same tab. They do not need to sign in to Domovoi or forward a code. Once "Sign in
to Tripo" is pressed, the link cannot be used again. If the sign-in was interrupted, create a new link. Meshy has no
invites.

After connecting, press "Refresh". The settings of limits and agent access open. Paid operations spend the credits of
the connected account. The owner of the Tripo account can revoke access in [Authorized apps in
Tripo](https://auth.tripo3d.ai/oauth/apps?locale=en).

### How to limit spending

For the first generation in Meshy you can set one run, a total budget of 63 credits, and 50 credits each per project,
issue and operation. That is enough for one model from text or an image. Check that the Meshy balance has at least 63
credits.

- Each service has its own budget. For Gemini give it in US cents, for Scenario in CU compute units, for the others in
  the service's credits. Together the agents can spend up to 80% of the amount. Domovoi checks the Meshy balance through
  its MCP server. For the other services, compare the budget with the balance yourself.
- The limits are the same for every project and every issue, and spending is counted separately. Issues without a
  project share one project limit. An agent will not start an operation that costs more than the limit per operation.
- In your own session, pass the issue number in `issue` and ask for an estimate with `preview: true`. For the native
  tools of Tripo and Meshy the fields are called `domovoi_issue` and `domovoi_preview`. On the command line use
  `--preview`. Check `cost` and `allowed` first.
- Every run reserves the amount before the service is called, including when it fails or the answer is lost. The log
  shows the reserves. See the actual charges at the provider. Changing keys and reconnecting do not refill the budget. A
  run limit of 0 closes new operations but leaves status checks and downloads.

[Meshy](https://docs.meshy.ai/en/api/remote-mcp) creates models, changes meshes and textures, and adds a skeleton and
animations. The agent sets the parameters of the operation, so Domovoi reserves the
[price](https://docs.meshy.ai/en/api/pricing) with the most expensive options. The agent passes references as an HTTPS
link: uploading files to Meshy is closed. Downloading a model counts towards the plan's monthly limit. For
[Scenario](https://docs.scenario.com/get-started/training/training-models/), prepare a model with references in the
service. The agent can request training, check its progress and use the resulting style with a compatible base model.
For both paid operations Domovoi asks for the price in advance.

Limit spending at the provider too. In
[ElevenLabs](https://elevenlabs.io/docs/help-center/technical/how-do-i-authorize-myself-using-an-api-key) leave the key
only the methods it needs and set a credit limit. For
[Gemini](https://ai.google.dev/gemini-api/docs/billing#project-spend-caps) set aside a project with a monthly limit, if
one is available. Google's limit may take effect with a delay. For [Tripo Studio
MCP](https://www.tripo3d.ai/product-doc/studio/mcp/mcp-guide) check the balance of the personal account and the price of
the chosen operation. Direct connections to providers and keys in the agent's environment bypass Domovoi's counter. The
local MCP is open to programs on the same computer without a token.

## Video analytics

1. In Google Cloud, enable YouTube Data API v3 and YouTube Analytics API. Set the redirect address of the OAuth web
   client to `<APP_ORIGIN>/youtube/callback`. On the API server set `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
   `YOUTUBE_REDIRECT_URI` with the same address, and `SECRETS_KEY`. Next.js does not need the keys.
2. In "Settings → Channels" an owner of the workspace connects a YouTube channel and sets its language. For a channel of
   one project, choose "All videos" with the name of the project. For a shared channel choose "Choose videos by hand".
   If the channel is already connected, save the change of mode. Press "Choose videos", select a project and tick the
   videos you need. A video can belong to one project. To remove videos, untick them and confirm. Their discussions are
   deleted. The videos stay on YouTube, and you can bring them back to the project by hand. Changing the mode by itself
   keeps all earlier links. In the "All videos" mode Domovoi compares the channel and the exact title with the issues at
   the Publication stage. If exactly one issue matches, the video is linked to it. Other publications go to "Videos →
   Analytics". Scheduled releases are shown in the calendar. The date is changed on YouTube.
3. Connect a Steam game in the project. Wishlist additions need a key of the Financial API Group. The channel's language
   is matched with the player's language in Steam, so set it in the channel's settings.
4. For visits from a particular publication, copy its Steam link from the video's card. For the profile, take the link
   from "Videos → Analytics → Steam links". Upload the CSV from Steamworks UTM Analytics broken down by tags in the same
   place. The latest upload replaces the previous one. The profile's data is included in the totals of the channel and
   the platform.

The formats of the report and of the API responses are described in "YouTube channels and publication analytics" in
`docs/api.md` of this repository.

## How it is built

- People sign in with an email and a password: the form asks the API for a session (`/auth/login`, `/auth/register` by
  an invite). The API has no name for a new person yet, so `/onboarding` asks for it and the Domovoi API stores it.
- `app/api/v1/[...path]/route.ts` is the only way to the services from the browser, the tray app and MCP clients:
  sign-in and the session, `/me`, `/workspaces/*`, `/invites/*`, `/connections/*`, `/admin/*`, `/mcp`. The rules are in
  `lib/proxy-policy.ts` and covered by a test. The access token lives in the tab's memory; after a reload the refresh
  cookie restores the session.
- Open pages update by themselves: `followChanges` in `lib/api.ts` keeps the stream `/workspaces/<slug>/events` open,
  and on every event the frame `components/shell.tsx` asks the lists and the issue to read their data again. The proxy
  passes this route on as a stream, without a time limit.
- Routes: `/` (the landing page), `/login`, `/onboarding`, `/invite/<token>`, `/connect`, `/w/<slug>/my`,
  `/w/<slug>/issues` (the old `/w/<slug>/team/<KEY>` leads there), `/w/<slug>/issue/<KEY-N>`, `/w/<slug>/recurring`,
  `/w/<slug>/measurements[/<id>]`, `/w/<slug>/projects[/<id>]`, `/w/<slug>/videos`, `/w/<slug>/video/<KEY-N>`,
  `/w/<slug>/models`, `/w/<slug>/model/<KEY-N>`, `/w/<slug>/contacts[/<id>]`, `/w/<slug>/conversations[/<id>]`,
  `/w/<slug>/settings`, `/admin`.
- Admin pages: `components/admin.tsx` has the overview, people and workspaces, read only. They are open to the admin,
  who is the first account of the server; the API checks the rights ("Admin pages" in `docs/api.md`). The admin opens
  `/admin` by a direct link.
- The site is drawn in the "Cast" edition of 00 (§20.17 of the design system): `AtmosphereCast` paints the figures of the elements
  marked with `atmosphereCastProps` on a canvas under the content. Paper is a calm surface, foil what is chosen or the main action,
  ink a destructive action. `@jourloy/00/cast/*` has the buttons, lists, dialogs, menus, tabs, tables and windows of 00 made into
  figures, and `@jourloy/00/cast/figures` the figures the pages use. A background inside a figure covers it, so a figure with rows has a padding
  of 6 px. A box that scrolls by itself or floats over the page has its own `AtmosphereCast`.
- On the first screen of the landing page (`components/landing-hero.tsx`) an agent is given an issue by dragging, a press or the
  Enter key.
  The pause in the header and the system setting for reduced motion turn the animation off; every choice stays
  available. Without WebGL 2 the figures are plain surfaces.
- The heavy slots on the landing page copy the window of the desktop app. When it changes there, update `HeavySlots` in
  `components/landing-sections.tsx` and the icons in `components/program-icon.tsx`.
- The installers of the tray app on the site come from the update manifests in the GitHub release (`lib/releases.ts`,
  refreshed every five minutes), which `npm run release` in `desktop/` and `selfhost/release.sh` publish. Until all
  three platforms are published with one version, the landing page has no download block.
- `components/session.tsx` checks the sign-in, `components/workspace.tsx` loads the workspace in one request,
  `components/shell.tsx` is the menu and the frame, and the C key opens a new issue. The side menu can be collapsed and
  expanded from the workspace menu, by clicking the edge of the panel or with ⌘B (Ctrl+B). On screens narrower than 1024
  px the menu opens from the top bar. The pin in a project's row keeps it at the top of the "Active projects" list. The
  API stores the pins: each member has their own, the same on all their devices. The number in a project's row is how
  many of its issues wait for you: agents' questions, your stages of videos and 3D models, checks when a project is
  launched. Above nine the menu shows `9+`. In the menu of an open project the sections “Videos”, “References” and
  “3D models” show their own part of it. Statuses and counters are set in Geist.
- Videos, 3D models, contacts and conversations appear in the menu of an open project. Links from the menu and from the
  project page (the "Videos" heading is a link to the section) pass the same `?project=<id>`. If the project is not
  given or not available, `components/project-section.tsx` opens the list of projects. On the page of a single issue,
  model, video or conversation the project is taken from the item itself.
- Claude, Codex and Antigravity are pixel ghosts from `components/agent-mark.tsx`, with the same grids as in the tray
  app (`desktop/src/ui/marks.js`). At 16 px it is a figure without a background, at 32 px a portrait in a circle. The
  mark is chosen by the agent's name; other agents have initials.
- "Now" (`/w/<slug>/now`) shows what the computers with the tray app are busy with: runs, load, heavy programs and the
  queue. The queue is one for all computers, and an issue leaves it as soon as one of them takes it. Only an owner sees the last lines of the log, "Wrap up", "Stop" and "Start now". While the page is visible it
  asks the API every 3 seconds, and only then does the app send data. It needs an app that reports `live: true`; with an
  earlier one the page asks to update it. If there are several computers, each run names its own, "Start now" asks where to start, and you choose whose
  "Load over a day" to show. "Wrap
  up" asks the agent to bring what it has begun to a working state, hand in the issue and finish. The button is on runs
  for which the app sends `wrapUp`: an earlier app, an analysis, an evaluation and a measurement do not have it. "Load
  over a day" (`components/pulse.tsx`) shows the processor, the graphics card and memory, and below them when agents ran
  heavy programs. A gap means the app was not running. Programs opened by a person are not on the chart. This needs an
  API with the migration `0074_charts.sql` and an app that records the load once a minute.
- "Settings → Rules" (`components/agent-rules.tsx`) shows what agents follow from the strongest to the
  weakest and who changes it; the order repeats the one in `backend/src/rules.rs`, change them together. The common rules,
  those of a project (also in the menu of its page) and notes on a computer (in its card) are edited in dialogs opened by
  buttons. "Show what an agent gets" shows the text the API puts together. This
  needs an API with the migration `0106_agent_rules.sql` and an app that passes the rules on. The rules are in "Rules for
  agents" in `docs/api.md`.
- In "Settings → Computers → Run limits" the number of slots for heavy programs is set by hand, or "Adjust the slots to the computer load" is turned on: then the app counts it on each computer (`heavyAuto`, the rules are in
  `docs/heavy-queue.md`). If other programs leave fewer slots, "Now" shows the reason. This needs an API with the
  migration `0079_heavy_auto.sql` and an app with this setting; with an earlier one the number set by hand applies.
- "Keep some memory free" next to it (`memoryGuard`) has the app start nothing new while the computer is short of memory;
  "Now" marks what waits for it. This needs an API with the migration `0097_memory_guard.sql` and an app with this setting.
- When an agent has used up its subscription limit, "Settings → Computers" shows when it will be back, for example "Claude
  will be back at 18:40". Its issues wait until then. In the agent's card in "Settings → Team" you can choose who takes them while the limit
  is used up. This needs an API with the migration `0066_agent_fallback.sql` and an app that reports the limits.
- In the header of "Settings" an owner of the workspace can open "Agent statistics" (`/w/<slug>/stats`). "Activity"
  shows runs or tokens over half a year by day in the browser's time zone. Press a day to see it in the "Run timeline". With
  no day chosen, the feed shows the last 24 hours. A run appears in it when it ends. Short runs that went side by side
  are one mark with a number: point at it or press it to see the list. This needs an API with
  `GET /workspaces/{slug}/runs` and `/runs/days`. "Token map" (`components/token-map.tsx`) divides the tokens of a
  period between projects and the kinds of work in them. The darker a rectangle, the more expensive one run is on
  average. This needs an API that returns `map` in `/runs/stats`. "How issues went" shows how many issues of each agent were
  accepted at once or after being sent back, and how many wait for an answer, are still open or canceled. "Cost of
  quality" compares the score of an issue's last evaluation with the tokens for all the work on it. Both charts count
  ordinary issues over the chosen period. This needs an API with `GET /workspaces/{slug}/runs/issues`. "Model
  comparison" shows, for each kind of work, the evaluator's average score, tokens and time per issue for each agent, its
  model and reasoning level. Runs can be filtered by project and by a label the issue has now. This needs an API with
  the migration `0068_run_efforts.sql` and an app that passes the model and the level. Runs of earlier versions say
  "Model not recorded". On the page "Language and look" all members can change the language, the theme, pause the interface animation, upload a
  photo, choose one of eight portraits or bring back the original one. The original portrait depends on the user's id,
  the ready-made ones on the keys in `lib/appearance.ts`. All of them are drawn by `components/person-mark.tsx`.
  Changing the order of variants in `lib/portraits.ts` changes portraits people already know. The site sends only a
  square thumbnail of 96 × 96 pixels. The API returns the appearance by member id in `Bootstrap.appearances`. After the
  `data: appearance` event, open tabs read the workspace again.
- The background and the animation apply to all comments and replies of the author in all their workspaces, old ones
  included. The preview and the discussions use one component, `components/comment-surface.tsx`. The system's reduced
  motion setting and the global pause of 00 keep the picture still.
- Labels: each has a color from the palette and a pixel icon, chosen in "Settings → Statuses and labels". The list of
  colors, icons and grids is `lib/labels.ts`, the colors themselves are in `components/label.module.css`, display and
  choice are in `components/label.tsx`. Meanings from the shared catalog are drawn by `AtmosphereIcon`, the rest are
  drawn here. The palette belongs only to labels and projects: statuses take the colors of 00. The API checks the same
  lists of names (`backend/src/labels.rs`); add a new name in both places.
- The color and icon of a project come from the same lists and are chosen in the project dialog next to the name. The
  icon is shown wherever the project is named: in the menu, the page title, lists, filters and the calendar. `LabelMark`
  draws it by the project, `ProjectMark` by its id. In the dark menu (`place="menu"`) the line and the fill switch to
  other steps of the color.
- Status icons: for statuses of the "In progress" group, the fill and the color depend on the place among the same kind
  of statuses in the workspace (`startedStep` in `lib/format.ts`). The closer to completion, the fuller; the first is
  `--a00-warning`, the last is `--a00-success`, and those between are `--a00-info`.
- The project type is optional: game, app or website. For a game you choose platforms and an engine, for an app and a
  website a framework; any project has languages and a link to the repository. Platforms are in `lib/format.ts`, the
  other lists in `lib/stack.ts`; the API checks the same names (`backend/src/projects.rs`), so add a new one in both
  places.
- When the agents have finished a project, a check mark appears next to its name in the side menu. Only the author of
  the project sees it, and it disappears on all their devices as soon as they open the project or any issue in it. This
  needs an API with the migration `0080_build_seen.sql`.
- When you create a project with agents, choose the scope of work at the "Basics" step or describe your own. Each
  project type has three options with examples. The wizard passes the choice in `build.scope`, apart from the project's
  description. In small projects one agent starts building at once. For the others the wizard turns on a plan and an
  evaluation of the build. The limit on tasks and the evaluation can be changed at the "Agents" step. The instructions
  are in `desktop/prompts`.
- An agent that could not cope is replaced on the spot. For a project, "Replace agents" opens the whole set
  (`components/build-agents.tsx`, the roles are `buildRoles` in `lib/builds.ts`); for a model or a video, the stage
  settings of the project; for an analysis, the choice of agent. For an ordinary issue with an open question, the button
  hands it to another agent's working status. The new agent starts a stage that is already under way from the beginning.
  The rules are in "Replacing agents" in `docs/api.md`.
- The sizes of buttons, fields and lists are the steps of 00; do not set heights and paddings of your own. One row has
  one size, buttons are 8 px apart, and the label sets the width of a button.
  - Regular, 48 px: a component without `size`, or `size="icon"` for a button with only an icon. The top bar, headings
    of pages and sections, filter bars, dialogs and forms. An input has no other size, so everything next to it is
    regular, even in a row.
  - Compact, 40 px: `sm` and `icon-sm`. Actions and properties inside a list row, a card, a side column or a popover,
    and the row of properties in the new issue dialog. The list there is `Select`: the compact size of `NativeSelect` is
    44 px.
  - `xs` is only for the header of a comment, `lg` only for the ways to sign in.
- The properties in the project dialog are fields of one size in a grid of three columns (`SelectField` in
  `components/projects.tsx`). The rows are full for any type: when you add a field, check a game, a website and a
  project without a type.
- Game statistics: `components/project-stats.tsx` shows Steam and Roblox metrics on the project page if these platforms
  are chosen: one line of numbers, with the chart and the values by day opening when you press a metric. The API
  collects them once an hour; the names and meaning of the metrics are in `lib/stats.ts`. Open data is available without
  a key, and a developer's key adds wishlists, sales, audience and revenue: "Game statistics" in `docs/api.md`.
- Mentions of agents: `components/mention-textarea.tsx` suggests names after `@`, `lib/mentions.ts` highlights them in a
  finished comment. The API decides whom a text calls (`Comment.mentions`), the site does not work it out itself; the
  rules are in "Mentions" in `docs/api.md`.
- The issue list (`components/issues-view.tsx`) can be filtered by type: issues, goals, project evaluations, videos, 3D
  models, animations, sets and their assets. Videos and models open on the pages of their stages. Other items open to
  the right of the list on a wide screen and on the `/issue/<KEY-N>` page on a narrow one. The new issue dialog can save
  a draft of a video, model, animation or set. Single assets are created in a set. To create several issues in a row,
  turn on "Create another" there: the title, description, files and dependencies are cleared, while
  the project and other properties stay for the next issue.
- Active goals come right after agents' questions. By default the author of a goal is responsible for it. The steps are
  its direct sub-issues, and canceled steps do not count towards progress. The author can mark the goal as reached by
  hand. When a goal is deleted, its steps stay.
- The issue menu: on a right click or a long press on a list row, `components/issue-menu.tsx` opens its own menu instead
  of the system one. The options for statuses, priorities, assignees and projects are shared with
  `components/pickers.tsx`, and the question before deletion is shared with the issue page.
- Dependencies: in the "Waits for" property (`components/blockers-picker.tsx`) you choose the issues that must be closed
  before agents take this one. This way you can line up a chain for the night, if the team has a checker that completes
  them without a person. This needs an API with the migration
  `0060_issue_blockers.sql` and an app that supports dependencies: earlier versions take such issues at once. The rules
  are in "Dependencies" in `docs/api.md`.
- Agents' questions: an issue with a `questionId` is in the first group of the list, "Waiting for your answer", and not
  in the group of its status; on its page the question itself is highlighted. The caption and the pulse are in
  `components/waiting.module.css`. The API decides when a question appears and is cleared: "Questions" in `docs/api.md`.
- The outcome of a run: under an agent's comment, `components/run-outcome.tsx` shows how long the run took and how many
  tokens it spent, and on a click the commits and the changed files. A run without a comment is a separate line in the
  discussion. "no commits" means the agent committed nothing; if the app does not know about commits, the line does not
  mention them. All members of the workspace see the outcome. Where the data comes from is in "Agent runs" in
  `docs/api.md`.
- Attachments: `components/attachments.tsx` uploads the files of an issue and shows them where the text refers to
  `attachment:<id>`. Signed links live from 12 to 18 hours and change every 6 hours: within that time the browser takes
  the file from its cache, and the page keeps the first link it got, otherwise a video would start over when the link
  changes. The rules are in "Attachments" in `docs/api.md`.
- Files in a text being written: `components/draft-files.tsx` takes them by paste, drag and drop or a button, puts a
  link at the cursor and uploads at once. This is how the new issue dialog, editing of a description, a brief and a
  video idea, comments and replies work. Until the text is saved it refers to a file by number (`attachment:1`); on
  saving, `withIds` from `lib/files.ts` replaces the numbers with ids. Only the text decides which files are attached:
  if the link is removed, the file is not in it. The new issue dialog takes a file dropped anywhere on the page, the
  other forms only one dropped on them.
- Videos: `components/videos.tsx` is the list and the calendar of publications, `components/video-view.tsx` the page of
  a video, `components/video-workflow.tsx` the "Set up stages" dialog in the "Videos" section. There you choose the
  stages and who is responsible for them, and add instructions and files. `components/video-route.tsx` is the animation
  of a video's path in this dialog, `lib/videos.ts` has the order of stages, dates, timecodes and the "Waiting for you"
  rule. The API decides what is possible at which stage: "Videos" in `docs/api.md`. The browser sends a file in parts
  straight to the storage, so the storage must accept requests from the site's origin (CORS). A video created in a
  project goes into the common issue list. Imports from YouTube need no action and are not included in issue counters.
  `/issue/<KEY-N>` of a video opens its page. In the video list, the calendar and the analytics you can view regular
  videos, Shorts and streams separately. The format can be corrected in the video's card.
  - In "Set up stages" you can turn on "Video analysis" between editing and review and assign an agent. It checks the
    latest version and leaves a report in the discussion. If every criterion gets at least 9 out of 10, the video moves
    on to review. Otherwise it goes back to editing. After three returns, a person decides on further changes.
  - Texts for platforms and translations appear only after acceptance. At publication a person chooses the languages and
    sends the video to the "Translations and texts" stage (`localization`), from which it returns with a version and
    publications in each language. The stage is part of the project's process, but it is in the video's stage bar only
    while the video is at it. The list of languages is `languageCodes` in `lib/analytics.ts`; which file to publish in a
    language is `readyVersion` in `lib/videos.ts`.
  - "File on your computer" is the name under which the agent uploaded the version: other agents find it by that name.
- To evaluate, choose "Evaluate project" in the project's "…" menu or the "Project evaluation" type in the new issue
  dialog. Leave the description empty to evaluate the whole project: it goes by seven fixed criteria, and the chart on
  the project page (`components/assessments.tsx`) compares it with the previous one. If you give a specific scenario,
  the evaluator picks from 3 to 8 criteria of its own, and such an evaluation is not compared with the overall ones.
  This needs an API with the migration `0074_charts.sql` and an app that knows the fixed criteria; an earlier one always
  picks its own. Automatic checks have fixed criteria: 7 for a 3D model, 5 each for a brief and a finished video, 6 for
  a build. A separate agent checks each criterion. For a good result all scores must be above 8 out of 10. The criteria
  cards (`components/evaluation-report.tsx`) show scores 0–4 in red, 5–8 in yellow, 9–10 in green. The original report
  is available in the discussion. For old reports `lib/issues.ts` reads the scores from Markdown if the evaluator's
  comment was not edited.
- 3D models: `components/models.tsx` is the list, `components/model-view.tsx` the page of a model. In the "3D models"
  section the "Set up stages" button opens the dialog `components/model-workflow.tsx`. There you choose who draws the
  references, splits the work, builds and checks the model. `lib/models.ts` has the order of stages, the names of
  undoing and the "Waiting for you" rule. At a review the latest version of the model or the references opens. Only that
  one can be accepted or sent back for changes. The list of stages and undoing the last decision open when you press the
  stage number. `components/model-version.tsx` builds the gallery and the download menu from the Markdown of the
  version. Links to files come from `components/attachments.tsx`. "Discussion" shows the threads with people in them,
  the evaluator's reports and the agent's open question. Other messages of agents and the history of changes can be
  turned on in the same tab. Only Codex and Antigravity can be asked to draw (`canDraw`), and the API checks the same
  rule: "3D models" in `docs/api.md`. The "Asset set" button starts work with a shared reference. When accepting it,
  the author chooses from 1 to 12 models and can describe the ones they need, one per line. The reference agent
  completes the list. On the "Assets" tab each model of the set has a card with a picture of its latest version. The
  number and the stage are shown until the model is saved. At the "Model review" stage it can be accepted with a button
  on the card, without opening the page. In the common list a set is one line, without its assets, and it gets into
  "Waiting for you" when any of them waits for a decision. Each model is built by a separate session of the "Modeling"
  agent, even if the project splits models into parts. Changes and acceptance are separate for each model.
  `/issue/<KEY-N>` of a model opens its page.
- A finished set can be repeated in another look: "Create variant" on its page (`components/set-variant.tsx`). Describe
  how the variant differs and accept the new shared reference. There is no need to choose the contents: the agents start
  all the models of the original set at once. A variant is a separate set with its own number, and the original does not
  change. This needs an API with the migration `0086_set_variants.sql`; update it before the site.
- To animate a finished model, open "3D models" → "New animation". Describe which model to find in the project and how
  it should move. The agent of the "Modeling" stage shows a picture and the path to the file. After you confirm, the
  agent of the "References" stage draws the key poses. Accept them to start the animation. Check the video and accept
  the result to have the agent save it in the project. You can ask for changes at every review.
- `components/stage.tsx` is shared by the stages of videos and models: the stage bar, the instructions with files and
  the reason why an agent will not start work.
- Video analytics: `components/video-analytics.tsx` is the list of videos by release day, the report and the Steam
  links, `components/video-performance.tsx` is one video: a table by language and two charts on one scale of days,
  YouTube and the game. It is also on the video's page. The calculations are in `lib/analytics.ts`:
  - Equal periods are compared: the days before the release and as many from it on, with the release day the first in
    the second period. While there is less data than chosen, both periods are shorter.
  - A channel's language is typed by hand, and Steam has names of its own; `languageKey` brings them to one code. A
    video in one language is compared by the players with that language in Steam, one in several by all players, with
    the languages broken down in the table.
  - The "Other Steam languages" row is all players without the video's languages: growth there too means the video is
    not the only reason.
- Contacts and conversations: `components/contacts.tsx` and `components/conversations.tsx`, with paged lists in
  `components/paged-list.tsx`. A contact's card is shared by the workspace. A project shows only the contacts linked to
  it, the conversations, their number and the date of the last message. To add an existing contact, enter the same
  email. Domovoi sends nothing. People and agents record whom they wrote to, when, and what the answer was. The API
  decides what state a conversation is in: "Contacts and conversations" in `docs/api.md`. Messages are shown as plain
  text and not Markdown: it is someone else's text, and pictures from it must not load by themselves.
- Marks of contact channels: the 16 × 16 grids and the links are in `lib/channels.ts`, the display in
  `components/channel.tsx`. The letter is drawn by `AtmosphereIcon`, the website is the globe from `lib/labels.ts`, the
  rest are drawn here. The API checks the same list of names (`backend/src/contacts.rs`); add a new name in both places.
- Settings (`components/settings.tsx`): pages in four groups, with a menu on the left and a list on a phone; the address keeps the
  page (`?tab=`), and older ones lead to where their settings are now. A subject is a sheet
  (`components/settings-panel.tsx`), and the foil glides to the chosen line of the menu.
- How agents work: the pages "Team" (`components/team.tsx`, `agent-cards.tsx`), "Computers" (`agent-computers.tsx`), "Projects"
  (`agent-projects.tsx`) and "Rules" (`agent-rules.tsx`) save through `components/automation.tsx`,
  `lib/automation.ts` has the names of the modes and the reasons why an agent will not start (the video page shows them
  too). The tray app carries out the settings, and it also reports whether the computer is online, which agents are
  ready and what they are busy with: "How agents work" in `docs/api.md`. There is no event for a computer that went
  offline, so the section reads the data again every 30 seconds. Agents take a project without a path in the app to work
  from the user's home folder. "Settings → Projects" marks such a project with the hint "no path set, add it
  in the app". Several devices can be connected to a workspace, for example a MacBook and a Windows PC: install the app
  on each and sign in to the same workspace. `components/devices.tsx` shows their system and connection, and there an
  owner changes the name or disconnects a device. In "Projects" they choose which device takes a project; the main one
  takes the rest. While a device is offline, its projects wait. This needs an API with the migration `0070_devices.sql`
  and a new app: an earlier one is shown as a device without a system. Creating a project with agents does not start
  without a folder: the stages wait in the app's queue, and the project page asks to choose a folder.
- `/connect` is opened by the tray app: an owner chooses a workspace and confirms the sign-in, the site returns the
  browser to `127.0.0.1` with a one-time code, and the app exchanges it for the agents' keys. The order is described in
  `docs/api.md`.
- Claude Code, Codex and Antigravity that a person starts on a computer with the tray app connect to its local MCP
  server without a key: `http://127.0.0.1:13036/<claude|codex|antigravity>` ("In your own sessions" in the project's
  README).
- An AI assistant in a browser, such as Claude or ChatGPT, is added there as a connector with the address `<origin>/mcp` and signs in
  with OAuth. `/oauth/authorize` (`components/authorize.tsx`) is where an owner chooses its projects and access. `/mcp`,
  `/oauth/token|register|revoke` and `/.well-known/oauth-*` are passed on to the API by `lib/connector-route.ts`; the list is
  `connectorTarget` in `lib/proxy-policy.ts`, and `proxy.ts` must not add a language to them. `APP_ORIGIN` here and `SITE_URL` in the
  API have to be the same address. The rules are in "Connector" in `docs/api.md`.
- An AI assistant with a computer of its own is invited in "Settings → Assistants" (`components/assistants.tsx`): an owner
  chooses its projects and gets a one-time code and the prompt to send (`lib/assistant.ts`). The prompt without a code is
  next to the downloads, if the release has `assistant.json`. The rules are in "Assistants" in `docs/api.md`.
- For other programs an owner adds agents in the settings; the MCP address is `<origin>/api/v1/mcp` with the agent's key
  in `Authorization: Bearer`.
