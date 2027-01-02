# Shared objects

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

```ts
type User = { id: string; name: string; kind: "human" | "app" | "intake" }; // intake — "Intake": it sends bugs and requests of clients
type Member = User & { role: "owner" | "member" | "app"; joinedAt: string };

type StatusType = "backlog" | "unstarted" | "started" | "completed" | "canceled";
// agentId — only in Bootstrap and only in the status of an agent, see "Statuses"
type Status = { id: string; name: string; type: StatusType; position: number; agentId?: string };

type Label = { id: string; name: string; color: LabelColor; icon: LabelIcon }; // the names are in "Labels"

type ProjectState = "planned" | "started" | "paused" | "completed" | "canceled";
type ProjectType = "game" | "app" | "site" | "other";
type GamePlatform = "steam" | "roblox" | "epic" | "gog" | "itch" | "playstation" | "xbox" | "nintendo"
                  | "app_store" | "google_play" | "browser";
type GameEngine = "godot" | "unity" | "unreal" | "roblox" | "gamemaker" | "construct" | "defold" | "cocos" | "bevy"
                | "phaser" | "three_js" | "renpy" | "rpg_maker" | "custom"; // custom — an engine of one's own
type Framework = "next_js" | "react" | "vue" | "nuxt" | "svelte" | "angular" | "astro" | "flutter" | "react_native"
               | "electron" | "tauri" | "swiftui" | "jetpack_compose" | "django" | "laravel" | "rails" | "wordpress";
type Language = "typescript" | "javascript" | "python" | "rust" | "go" | "c_sharp" | "cpp" | "c" | "java" | "kotlin"
              | "swift" | "dart" | "gdscript" | "luau" | "lua" | "php" | "ruby" | "elixir";
type Project = {
  id: string; name: string; description: string; state: ProjectState;
  build: { identifier: string; stage: BuildStage } | null;
  type: ProjectType | null; platforms: GamePlatform[]; // only a game has platforms
  engine: GameEngine | null; framework: Framework | null; // only a game has an engine, only an app or a site has a framework
  languages: Language[]; repository: string | null; // an https:// link
  color: LabelColor; icon: LabelIcon; // the same names as for labels
  lead: User | null; targetDate: string | null; createdAt: string; updatedAt: string;
  issueCount: number; completedIssueCount: number; // completed: a status of the type completed; canceled counts in neither
  ships: boolean;                                  // releases are set up or there has been one, see "Releases"
  testBuilds: boolean;                             // the same for "Test builds"
  branches: boolean;                               // a computer has told of its branches ("Branches")
  agentIds: string[];                              // the agents that take issues of the project, see "Statuses"
};

// 0 — no priority, 1 — urgent, 2 — high, 3 — medium, 4 — low (as in Linear)
type Priority = 0 | 1 | 2 | 3 | 4;

type IssueBrief = { id: string; identifier: string; title: string; status: Status };

// Project fields that a person chooses: type, engine (games), framework (apps and sites), languages and platforms (games)
type ProjectStack = {
  type: ProjectType | null; engine: string | null; framework: string | null; languages: string[]; platforms: string[];
};

type Issue = {
  id: string; identifier: string; // "<workspace.key>-<number>"
  number: number;
  title: string; description: string; // Markdown
  status: Status; priority: Priority;
  light: boolean | null; // load on the computer: true — light, false — usual, null — an agent has not determined it yet;
                         // see "How agents work"
  requires: string[]; // what a computer has to have for its agents to work on it, see "What an issue requires"
  assignee: User | null; creator: User;
  role: { id: string; name: string; skill: Skill } | null; // whose work it is, see "Team"
  // performers — for agents only: who may do it, the best first; roleId: null — given to the agent by name
  performers?: { id: string; model: string; roleId: string | null }[];
  labels: Label[];
  // stack — only on a single issue (GET …/issues/{id}, MCP get_issue): what the project is made with, agents stick to it
  // rules — there too, if the project has any: "Rules for agents"
  project: { id: string; name: string; stack?: ProjectStack; rules?: string } | null;
  parent: IssueBrief | null; childCount: number;
  client: { contact: { id: string; name: string } | null; // whom it is for; null: nobody, see "Whom an issue is for"
            deal: { id: string; identifier: string; title: string; projectId: string } | null } | null;
  blockedBy: IssueBrief[]; // the issues it waits for, by number, closed ones too; see "Dependencies"
  requests?: RoleRequest[] | null; // only on a single issue: what its agents have asked other roles for, see "Requests between roles"
  dueDate: string | null; sortOrder: number;
  createdAt: string; updatedAt: string; completedAt: string | null; canceledAt: string | null;
  commentCount: number;
  kind: "task" | "goal" | "evaluation" | "measurement" | "video" | "model" | "animation" | "set" | "asset" | "reference"
      | "post"  // an issue with a Telegram post, see "Telegram posts"
      | "deal"; // see "Deals"
  goalProgress: { done: number; total: number } | null; // goals only
  scores: number[] | null; // scores from the latest project evaluation report
  evaluateProject: boolean; // a separate issue for evaluating the project
  measure: boolean; // a project measurement, see "Measurements"
  questionId: string | null; // the agent's comment that waits for a person's answer; see "Questions"
  video: VideoMark | null; // the video's stage and who is responsible for it, see "Videos"
  model: ModelMark | null; // the stage and who is responsible for it, see "3D models"
  article: { stage: ArticleStage } | null; // see "Articles"

  deal: DealMark | null; // the stage and whom it waits for, see "Deals"
  postStage: PostStage | null; // Telegram posts only, see "Telegram posts"
  recurrence: { id: string; schedule: Schedule } | null; // what created it on a schedule, see "Recurring issues"
  deletesAt: string | null; // archived issues only: when it will be deleted, see "Archive"
  unseen?: true; // in the list only: done and not seen, see "Seeing completed issues"
};

type Comment = {
  id: string; issueId: string; parentId: string | null; // replies are one level deep, as in Linear
  author: User; body: string; createdAt: string; editedAt: string | null;
  evaluation: boolean; // the evaluator's summary report
  report: (Pick<Evaluation, "kind" | "scores"> & { note?: string }) | null;
  mentions: User[]; // enabled agents that the text calls, in order; see "Mentions"
  retry: boolean; // the agent has stopped by itself, see "Stopped agents"
};

// A file of an issue, see "Attachments"
type Attachment = {
  id: string; fileName: string; contentType: string; size: number; author: User; createdAt: string;
  markdown: string;           // insert it into a text to show the file
  url: string | null;         // to open; only for images, video and audio
  downloadUrl: string | null; // to download; both links are signed, live 12–18 hours and stay the same within 6 hours
};

type Activity = {
  id: string; actor: User; createdAt: string;
  kind: "created" | "title" | "description" | "status" | "priority" | "assignee"
      | "labels" | "project" | "parent" | "due_date"
      | "blockers" // numbers of the issues it waits for, separated by commas
      | "light" // load: "light" or "usual", from: null — before the first check
      | "requires" // systems and tags of computers, separated by commas
      | "role" // the role of the team
      | "client" // the name of the contact or the number of the deal
      | "stage" | "version"; // the stage and version number of a video or a 3D model, the stage of a deal
  from: string | null; to: string | null; // names for display: status, assignee, project…
};
```
