/* Client of the Domovoi API (../../backend, contract ../../docs/api.md) behind the same-origin proxy. */

import type {Analysis, AnalysisRequest, AnalysisSummary} from "./analyses";
import type {Archive, ArchiveKind, ArchiveTerms} from "./archive";
import type {Appearance} from "./appearance";
import type {Billing, Checkout} from "./billing";
import type {Channel, LinkChannel} from "./channels";
import type {LabelLook} from "./labels";
import {t} from "./language";
import type {Live, LiveCommand} from "./live";
import type {Schedule} from "./recurrences";
import type {Framework, GameEngine, Language} from "./stack";

/** `intake` — "Intake", the author of bugs and requests that came by a project's link. */
export type User = {id: string; name: string; kind: "human" | "app" | "intake" | "assistant"};
export type Role = "owner" | "member" | "app";
export type Member = User & {role: Role; joinedAt: string};

export type StatusType = "backlog" | "unstarted" | "started" | "completed" | "canceled";
/** `agentId`: the agent that takes issues from this status; it comes and goes with the agent. Not in the status of an issue. */
export type Status = {id: string; name: string; type: StatusType; position: number; agentId?: string | null};
export type Label = {id: string; name: string} & LabelLook;

export type ProjectState = "planned" | "started" | "paused" | "completed" | "canceled";
export type ProjectType = "game" | "app" | "site" | "other";
export type BuildSetup = {
	scope: string | null;
	analysisId?: string | null;
	analystId: string | null;
	artistId: string | null;
	/** The author's own files; in a new project they go instead of an artist. */
	referenceIds: string[];
	builderId: string;
	workers: string[];
	maxWorkers: number;
	reviewerId: string | null;
	allowModels: boolean;
	modelArtistId: string | null;
	modelerId: string | null;
};
/** Who does the stages from now on; a role that is not given stays as it is. */
export type BuildAgents = Partial<
	Record<"analystId" | "artistId" | "builderId" | "reviewerId" | "modelArtistId" | "modelerId", string>
> & {
	/** In the order of the workers they replace. */
	workers?: string[];
};
export type BuildStage =
	| "analysis"
	| "analysis_review"
	| "references"
	| "references_review"
	| "planning"
	| "worker"
	| "building"
	| "assets"
	| "review"
	| "demo"
	| "done";
export type Build = BuildSetup & {
	identifier: string;
	stage: BuildStage;
	revision: number;
	returns: number;
	assignee: User | null;
	questionId: string | null;
	market: {kind: "report" | "question" | "decision"; text: string}[];
	taskWorkers: string[];
	results: string[];
	models: {identifier: string; title: string; stage: ModelStage; questionId: string | null}[];
};
/** Where a game comes out; `Platform` is about videos. */
export type GamePlatform =
	| "steam"
	| "roblox"
	| "epic"
	| "gog"
	| "itch"
	| "playstation"
	| "xbox"
	| "nintendo"
	| "app_store"
	| "google_play"
	| "browser";
export type Project = {
	id: string;
	/** `awaitedBy`: the author, from the end of the work until they open the project. Not in older APIs. */
	build: (Pick<Build, "identifier" | "stage"> & {awaitedBy?: string | null}) | null;
	name: string;
	description: string;
	state: ProjectState;
	type: ProjectType | null;
	/** Only a game has them. */
	platforms: GamePlatform[];
	engine: GameEngine | null;
	framework: Framework | null;
	languages: Language[];
	/** A link, `https://` only. */
	repository: string | null;
	lead: User | null;
	targetDate: string | null;
	createdAt: string;
	updatedAt: string;
	issueCount: number;
	completedIssueCount: number;
	/** It has a file that says how to release it, or was released before. Not in older APIs. */
	ships?: boolean;
	/** It has a file that says how to build it for tests, or was built before. Not in older APIs. */
	testBuilds?: boolean;
	/** A computer has told of its branches. Not in older APIs. */
	branches?: boolean;
	/** The agents that take issues of the project: only their statuses are shown for it. Not in older APIs. */
	agentIds?: string[];
} & LabelLook;

/** The platforms the API collects statistics from. */
export type StatPlatform = Extract<GamePlatform, "steam" | "roblox">;
export type StatPoint = [day: string, value: number];
export type StatSource = {
	platform: StatPlatform;
	/** The game as the platform calls it. */
	name: string;
	url: string;
	hasKey: boolean;
	/** `key` — the platform refused the key, `unavailable` — some data did not come. */
	error: "key" | "unavailable" | null;
	collectedAt: string | null;
	/** The last 90 days, from old to new; see lib/stats.ts. */
	metrics: Record<string, StatPoint[]>;
};
/** `keysAllowed`: the server can keep keys. */
export type ReleaseMarker = {identifier: string; name: string; publishedAt: string; platform: Platform; channel: string | null};
/** A task or a goal of the project closed in the last 91 days. */
export type ClosedIssue = {identifier: string; title: string; completedAt: string};
export type ProjectStats = {
	sources: StatSource[];
	keysAllowed: boolean;
	markers?: ReleaseMarker[];
	/** Not in older APIs. */
	closed?: ClosedIssue[];
	/** Reached goals. Not in older APIs. */
	goals?: ClosedIssue[];
};
/** One assessment of a whole project: what it came to outlives its issue. */
export type Assessment = {
	id: string;
	createdAt: string;
	/** null: the issue is deleted. */
	identifier: string | null;
	title: string | null;
	scores: {name: string; score: number; reason: string}[];
};
export type YoutubeChannel = {
	projectId: string | null;
	id: string;
	externalId: string;
	name: string;
	language: string;
	mine: boolean;
	error: string | null;
	collectedAt: string | null;
};
export type ChannelList = {channels: YoutubeChannel[]; configured: boolean};
export type YoutubeUpload = {id: string; title: string; publishedAt: string};
export type YoutubeSelection = {id: string; title: string; publishedAt: string | null; scheduledAt: string | null; selected: boolean};
export type YoutubeDay = [
	day: string,
	views: number,
	likes: number,
	comments: number,
	shares: number,
	minutes: number,
	subscribers: number,
];
export type Publication = Pick<VideoPost, "id" | "platform" | "channelId" | "channel" | "language" | "publishedAt" | "url"> & {
	identifier: string;
	name: string;
	metrics: YoutubeDay[] | null;
	refreshedAt: string | null;
};
export type Traffic = {
	platform: Platform;
	channelId: string | null;
	channel: string;
	postId: string | null;
	title: string | null;
	visits: number;
	tracked: number;
	wishlists: number;
	purchases: number;
};
export type Analytics = {posts: Publication[]; utm: {start: string; end: string; importedAt: string; rows: Traffic[]} | null};

export type ArticleStage =
	| "idea"
	| "research"
	| "plan"
	| "plan_review"
	| "writing"
	| "check"
	| "pictures"
	| "review"
	| "localization"
	| "publication"
	| "published";
export type ArticleVersion = {
	id: string;
	/** `research` — what was found, `plan` or `text`. */
	kind: "research" | "plan" | "text";
	language: string;
	number: number;
	author: User;
	title: string;
	/** The address of the page in the blog. */
	slug: string;
	/** For search engines. */
	description: string;
	tags: string[];
	/** Markdown; a text names facts as `[^number]`. */
	body: string;
	/** Of a translation: the text it was made from. */
	sourceId: string | null;
	coverAlt: string;
	createdAt: string;
};
export type ArticleSource = {number: number; url: string | null; knowledgeId: string | null; title: string; published: string};
/** `found` — the app has read the quote at the source, `unread` — the page would not open, `wrong` — a check has turned it down. */
export type ArticleFact = {number: number; source: number; claim: string; quote: string; state: "found" | "unread" | "wrong"; note: string};
/** `drawn` by the artist, `found` on sites with free pictures. */
export type PictureWay = "drawn" | "found";
/** Whose a found picture is and on what terms: readers see it under the picture. */
export type ArticleCredit = {attachmentId: string; title: string; author: string; license: string; licenseUrl: string; url: string};
export type BlogCheck = "opens" | "indexed" | "title" | "description" | "canonical" | "data" | "languages" | "sitemap";
/** The article on the blog in one language. */
export type ArticlePublication = {
	language: string;
	/** What the blog has; `null` before the first time and once it is taken away. */
	versionId: string | null;
	removing: boolean;
	url: string;
	firstSentAt: string | null;
	sentAt: string | null;
	/** Failed ones in a row; without `retryAt` only a person can go on. */
	attempts: number;
	retryAt: string | null;
	error: string;
	/** What the blog itself has answered. */
	details: string;
	/** What the page has for search engines; `null` until it has been looked at. */
	live: {name: BlogCheck; ok: boolean}[] | null;
};
/** An article as a list has it. */
export type ArticleBrief = {
	id: string;
	identifier: string;
	title: string;
	project: {id: string; name: string};
	stage: ArticleStage;
	stageAt: string;
	minutes: number;
	language: string;
	/** What it is translated into. */
	languages: string[];
	/** A person looks at the outline before the text is written. */
	reviewPlan: boolean;
	/** Whether readers see the marks and the list of sources. */
	showSources: boolean;
	/** Where agents take pictures from; empty: no pictures. */
	pictures: PictureWay[];
	publishAt: string | null;
	coverId: string | null;
	coverAlt: string;
	acceptedVersionId: string | null;
	assignee: User | null;
	agentModel: string;
	role: {id: string; name: string; skill: Skill} | null;
	undoTo: ArticleStage | null;
	creator: User;
	questionId: string | null;
	createdAt: string;
	updatedAt: string;
	deletesAt: string | null;
	/** Of the pages in the blog, the original first. */
	urls: string[];
};
export type Article = ArticleBrief & {
	/** The subject and the wishes, in the person's words. */
	description: string;
	instructions: string;
	/** From how many words to how many. */
	words: [number, number];
	minSources: number;
	/** The newest first. */
	versions: ArticleVersion[];
	sources: ArticleSource[];
	facts: ArticleFact[];
	credits: ArticleCredit[];
	publications: ArticlePublication[];
	/** `null` — the project has no blog; otherwise whether its address is known. */
	blog: boolean | null;
};
/** What people decide about an article. */
export type ArticleSettings = Pick<ArticleBrief, "minutes" | "language" | "languages" | "reviewPlan" | "showSources" | "pictures" | "publishAt">;
export type ArticleText = Pick<ArticleVersion, "title" | "slug" | "description" | "tags" | "body" | "coverAlt"> & {language: string};

export type KnowledgeUse = "cite" | "context" | "style";
export type KnowledgeItem = {
	id: string;
	kind: "file" | "link" | "note";
	use: KnowledgeUse;
	/** Of a file its name. */
	title: string;
	/** The address of a link, the text of a note. */
	body: string;
	size: number | null;
	createdAt: string;
	downloadUrl: string | null;
};
/** The blog of a project, which takes its articles. */
export type Blog = {
	address: string | null;
	/** What it says it has; empty when it has not said. */
	languages: string[];
	/** `null` — not checked since the address or the key has changed. */
	works: boolean | null;
	error: string;
	checkedAt: string | null;
	/** The issue an agent connects it by. */
	issue: string | null;
};

/** 0 — no priority, 1 — urgent, 2 — high, 3 — medium, 4 — low. */
export type Priority = 0 | 1 | 2 | 3 | 4;

export type IssueBrief = {id: string; identifier: string; title: string; status: Status};
export type IssueKind =
	| "task"
	| "goal"
	| "evaluation"
	| "measurement"
	| "video"
	| "model"
	| "animation"
	| "set"
	| "asset"
	| "reference"
	/** The issue has a post for Telegram. */
	| "post"
	| "article"
	| "deal";
export type GoalProgress = {done: number; total: number};
export type Issue = {
	kind?: IssueKind;
	goalProgress?: GoalProgress | null;
	scores?: number[] | null;
	evaluateProject?: boolean;
	id: string;
	identifier: string;
	number: number;
	title: string;
	description: string;
	status: Status;
	priority: Priority;
	/** What the agent found in the write-up or before the work: a light issue barely loads the computer; null: it has not looked yet. */
	light?: boolean | null;
	/** The system and the tags a computer has to have for its agents to work on the issue. Absent from older APIs. */
	requires?: string[];
	assignee: User | null;
	/** Whom of the team it is for; without a role and an assignee the lead does it. Absent from older APIs. */
	role?: {id: string; name: string; skill: Skill} | null;
	creator: User;
	labels: Label[];
	project: {id: string; name: string} | null;
	parent: IssueBrief | null;
	/** What the issue waits for, closed ones included; an API older than this page gives none. */
	blockedBy?: IssueBrief[];
	/** Only on the page of the issue. */
	requests?: RoleRequest[] | null;
	childCount: number;
	dueDate: string | null;
	sortOrder: number;
	createdAt: string;
	updatedAt: string;
	completedAt: string | null;
	canceledAt: string | null;
	commentCount: number;
	/** The agent's comment that waits for an answer from people; an API older than this page gives none. */
	questionId?: string | null;
	/** The issue is a video: it has a page of its own. */
	video?: {stage: VideoStage} | null;
	/** The same for a 3D model. */
	model?: {stage: ModelStage} | null;
	/** The same for an article for the blog of its project. */
	article?: {stage: ArticleStage} | null;
	/** The same for a deal with a client. */
	deal?: {stage: DealStage} | null;
	/** Whom the issue is for. Absent from older APIs. */
	client?: (Client & {deal: {projectId: string} | null}) | null;
	/** What made the issue by its schedule. */
	recurrence?: {id: string; schedule: Schedule} | null;
	/** Only for an archived issue: when it is deleted. */
	deletesAt?: string | null;
	/** Only in a list: somebody else has finished it, and the viewer has not opened it since. */
	unseen?: boolean;
};

/** The client of an issue: a contact, or a deal with the contact it has. */
export type Client = {
	contact: {id: string; name: string} | null;
	deal: {id: string; identifier: string; title: string} | null;
};

/** A recurring issue: what to create and when. Every save sends all of it. */
export type RecurrenceInput = {
	title: string;
	description: string;
	/** `null` for a measurement: it goes to the work status of its agent. */
	statusId: string | null;
	/** Each issue measures the project; an API older than this page gives none. */
	measure?: boolean;
	priority: Priority;
	assigneeId: string | null;
	/** The role each issue is for. Absent from older APIs. */
	roleId?: string | null;
	labelIds: string[];
	/** What a computer has to have for each issue. Absent from older APIs. */
	requires?: string[];
	projectId: string | null;
	/** Whom each issue is for: a contact or a deal, not both. Absent from older APIs. */
	contactId?: string | null;
	dealId?: string | null;
	schedule: Schedule;
	paused: boolean;
};
export type Recurrence = RecurrenceInput & {
	id: string;
	/** The day of the next issue, as long as the last one is closed by then. */
	nextOn: string;
	/** The last issue it made that still exists. */
	issue: IssueBrief | null;
};

export type Verdict = "better" | "worse" | "same";
export type MeasurementMetric = {
	id: string;
	name: string;
	unit: "fps" | "ms" | "s" | "mb" | "kb" | "count" | "percent" | "score";
	better: "higher" | "lower";
};
export type Commit = {sha: string; subject: string};
type Against = {value: number; measurementId: string; verdict: Verdict};
export type Measurement = {
	id: string;
	/** The issue it came from, while it exists. */
	issue: string | null;
	agent: string;
	computer: string;
	/** The same for measurements that can be compared. */
	line: string;
	scenario: number;
	scenarioNote: string | null;
	commit: Commit;
	/** By the metric: the median with the lowest and the highest sample, next to the time before and to the baseline. */
	values: Record<string, {value: number; low: number; high: number; before: Against | null; baseline: Against | null}>;
	/** Why a metric was not taken. */
	skipped: Record<string, string>;
	culprits: {metric: string; commit?: Commit; note?: string}[];
	createdAt: string;
	/** `null` while the agent looks for the commit. */
	finishedAt: string | null;
};
export type ProjectMeasurements = {
	metrics: MeasurementMetric[];
	method: string | null;
	baselineId: string | null;
	schedule: Recurrence | null;
	/** The oldest first. */
	measurements: Measurement[];
};
export type MeasuredProject = {
	projectId: string;
	count: number;
	/** Names of the metrics that changed in the last one. */
	last: {createdAt: string; searching: boolean; worse: string[]; better: string[]} | null;
	schedule: Recurrence | null;
};

/** Where a video is: the author's idea, then work and checks in turn, then out on the platforms. */
export type VideoStage = "idea" | WorkStage | "published";
/** The stages somebody answers for; agents can answer for all but `review` and `publication`. */
export type WorkStage = "brief" | "brief_review" | "production" | "video_check" | "review" | "localization" | "publication";
export type VideoFormat = "video" | "short" | "stream";
export type Platform = "youtube" | "tiktok" | "instagram";

export type VideoWorkflow = {
	projectId: string;
	platforms: Platform[];
	channelIds: string[];
	/** Videos go past a stage that is not enabled. */
	stages: {stage: WorkStage; enabled: boolean; assignee: User | null; instructions: string; files: StageFile[]}[];
};
/** A file to be taken into account at a stage; the link is signed and expires. */
export type StageFile = {id: string; fileName: string; size: number; downloadUrl: string | null};
export type VideoWorkflowInput = {
	platforms: Platform[];
	channelIds: string[];
	stages: {stage: WorkStage; enabled: boolean; assigneeId: string | null; instructions: string; files: string[]}[];
};

export type VideoPost = {
	id: string;
	channelId: string | null;
	channel: string | null;
	/** What its texts are written in: of the translation, else of the channel, else of the video. */
	language: string | null;
	/** Which translation is published here; null is the video itself. */
	translation: string | null;
	youtubeId: string | null;
	scheduledAt: string | null;
	platform: Platform;
	title: string;
	text: string;
	url: string | null;
	publishedAt: string | null;
};
/** `url` plays the file, `downloadUrl` saves it; both are signed and expire. */
export type VideoVersion = {
	id: string;
	/** Common to the video and its translations. */
	number: number;
	/** Only of a translation. */
	language: string | null;
	author: User;
	fileName: string;
	contentType: string;
	size: number;
	createdAt: string;
	url: string;
	downloadUrl: string;
};
/** In a list the long texts are empty and there are no versions. */
export type Video = {
	imported: boolean;
	format: VideoFormat;
	id: string;
	identifier: string;
	title: string;
	idea: string;
	brief: string;
	project: {id: string; name: string};
	stage: VideoStage;
	stageAt: string;
	/** Who answers for the current stage. */
	assignee: User | null;
	creator: User;
	publishAt: string | null;
	posts: VideoPost[];
	versionCount: number;
	acceptedVersionId: string | null;
	/** What it is made in, once the owner has said so, and what it is translated into: codes such as "en". */
	language: string | null;
	languages: string[];
	questionId: string | null;
	commentCount: number;
	createdAt: string;
	updatedAt: string;
	/** Newest first. */
	versions: VideoVersion[];
};
export type VideoPatch = {
	format?: VideoFormat;
	title?: string;
	idea?: string;
	brief?: string;
	publishAt?: string | null;
	platforms?: Platform[];
	addChannelId?: string;
	/** Which translation the added channel is for. */
	channelLanguage?: string;
	removePostId?: string;
	posts?: {id: string; platform: Platform; title?: string; text?: string}[];
};

/**
 * Where a 3D model is: a person describes it, the lead writes it up, the artist draws it, the modeler builds and saves it, and
 * a person accepts the pictures and the model. What the team has nobody for is left out; two modelers share the building, and
 * a checker looks at the result first.
 */
export type ModelStage =
	| "idea"
	| "brief"
	| "finding"
	| "source_review"
	| "motion_references"
	| "motion_review"
	| "animating"
	| "animation_review"
	| "saving_animation"
	| "references"
	| "references_review"
	| "asset_plan"
	| "assets"
	| "planning"
	| "parts"
	| "modeling"
	| "model_check"
	| "model_review"
	| "saving"
	| "saved";
/** The work of a role passes without a person: always, or when the average or each score of the check reaches `threshold`. */
export type AutoAccept = {rule: "always" | ReviewRule; threshold: number | null};
/** A part of the model, made by one agent next to the others. In a list its texts are empty. */
export type ModelPart = {
	number: number;
	assignee: User | null;
	model: string;
	title: string;
	task: string;
	result: string;
	doneAt: string | null;
};
/** Each stage has its own version numbers. The body is Markdown that shows files of the issue. */
export type ModelVersion = {
	id: string;
	stage: "brief" | "references" | "modeling" | "finding" | "motion_references" | "animating";
	number: number;
	author: User;
	body: string;
	createdAt: string;
	/** The shared references of the set, shown with each of its models. */
	ofSet: boolean;
};
export type AssetOrder = {assetCount: number; requestedAssets: string[]};
/** What accepted references become: the same issue goes on as something else. */
export type ReferenceTarget = "task" | "model" | "set" | "animation";
export type ReferenceTurn = {into: ReferenceTarget; description: string; statusId?: string; performerId?: string} & Partial<AssetOrder>;
/** In a list the long texts are empty and there are no versions. */
export type Model = {
	isAnimation: boolean;
	automatic: boolean;
	/** The build that ordered the model; its agents are set there. */
	buildIdentifier: string | null;
	isSet: boolean;
	/** Pictures on their own: nothing is built by them until a person turns them into something. Older servers send none. */
	isReference?: boolean;
	setIdentifier: string | null;
	/** The finished set, or the model of it, that this one repeats in another look. Older servers send none. */
	variantOf?: string | null;
	assetCount: number | null;
	requestedAssets: string[];
	/** `reviewId` is the version that waits for a person's decision. */
	assets: (Build["models"][number] & {reviewId: string | null})[];
	id: string;
	identifier: string;
	title: string;
	description: string;
	project: {id: string; name: string};
	stage: ModelStage;
	stageAt: string;
	/** The agent of the current stage; the model's author while a person has to act. */
	assignee: User | null;
	/** What the agent runs on; empty: what is set for the agent. */
	agentModel: string;
	/** The role it does the stage in. */
	role: {id: string; name: string; skill: Skill} | null;
	/** The agent a person has chosen to make it, before the team. */
	performer: User | null;
	/** What the owner has told the role. */
	instructions: string;
	files: StageFile[];
	/** The stage a person can take the model back to. */
	undoTo: ModelStage | null;
	/** Of the current round of work. */
	parts: ModelPart[];
	creator: User;
	questionId: string | null;
	/** The issue or model another role needs it for. Absent from older APIs, like `requests`. */
	requestedFor?: string | null;
	/** Only on the page of the model. */
	requests?: RoleRequest[] | null;
	commentCount: number;
	createdAt: string;
	updatedAt: string;
	/** Only for an archived model: when it is deleted. */
	deletesAt?: string | null;
	/** Newest first. */
	versions: ModelVersion[];
};

/** What the review bar is held against: the average of the scores or each of them. */
export type ReviewRule = "average" | "minimum";

export type EvaluationReport = {
	kind: "project" | "video" | "video_check" | "model" | "build" | "review";
	scores: {name: string; score: number; reason: string}[];
	note?: string;
	/** A review: the step's bar it was measured against, `null` — none. A model: the bar of its project's auto-accept, if any. */
	threshold?: number | null;
	/** With `threshold`: how the scores met the bar; older reports have none and were held by the average. */
	rule?: ReviewRule | null;
};
export type Comment = {
	evaluation?: boolean;
	report?: EvaluationReport | null;
	id: string;
	issueId: string;
	parentId: string | null;
	author: User;
	body: string;
	/** The agents the body calls, as the API read it; the first one answers. */
	mentions: User[];
	/** The agent has stopped by itself and only waits to be started again. */
	retry?: boolean;
	createdAt: string;
	editedAt: string | null;
};

/** An issue whose agent has stopped by itself; `body` is the comment it left. */
export type StoppedIssue = {
	id: string;
	identifier: string;
	title: string;
	projectId: string | null;
	agentId: string;
	body: string;
	at: string;
};

/** A file of an issue or a message. The texts of an issue show it where they say `attachment:<id>`; the links are signed and expire. */
export type Attachment = {
	id: string;
	fileName: string;
	contentType: string;
	size: number;
	author: User;
	createdAt: string;
	/** Shows the file; only for a picture, a video or a sound. */
	url: string | null;
	downloadUrl: string | null;
};

/** Somebody outside the workspace whom the projects are told about. */
export type Contact = {
	id: string;
	name: string;
	organization: string;
	email: string | null;
	/** Social networks, a phone, a site; `value` is a name there, a number or a link. */
	links: {channel: LinkChannel; value: string}[];
	note: string;
	creator: User;
	createdAt: string;
	updatedAt: string;
	conversationCount: number;
	lastMessageAt: string | null;
};
export type ContactInput = Pick<Contact, "name" | "organization" | "email" | "links" | "note">;

/** `new` is a request nobody has sorted out yet; a person moves the deal on from `sorted`. */
export type DealStage = "new" | "sorted" | "talks" | "offer" | "won" | "lost";
/** What a visitor has typed into the form of a site, word for word. */
export type ClientRequest = {
	text: string;
	name: string;
	email: string;
	phone: string;
	company: string;
	/** The form's own fields in its order. */
	fields: {name: string; value: string}[];
	/** Attachments of the deal; without an `id` the storage has not taken the file. */
	files: {id: string | null; name: string; size: number}[];
};
/** Money, with the code of its currency. */
export type Amount = {value: number; currency: string};
export type Deal = {
	id: string;
	identifier: string;
	title: string;
	/** What the client wants, in the words of whoever has sorted the request out; empty in a list. */
	description: string;
	project: {id: string; name: string};
	stage: DealStage;
	stageAt: string;
	/** Whoever it waits for: the agent that sorts it out, then its owner. */
	assignee: User | null;
	/** Who leads it; `null` — anybody. */
	owner: User | null;
	/** When to write to the client again: from then on the deal waits for its owner. */
	remindAt: string | null;
	/** What it is worth. */
	amount: Amount | null;
	contact: {id: string; name: string; organization: string; email: string | null} | null;
	/** `null` for a deal written down by hand, and in a list. */
	request: ClientRequest | null;
	creator: User;
	questionId: string | null;
	commentCount: number;
	conversationCount: number;
	createdAt: string;
	updatedAt: string;
};
export type DealPatch = {title?: string; description?: string; contactId?: string | null; ownerId?: string | null; remindAt?: string | null; amount?: Amount | null; stage?: DealStage};
/** The link a project's site sends requests to; `owner` leads the new ones. */
export type DealForm = {owner: User | null; issuedAt: string};

/**
 * How many issues wait for the viewer, by the id of the project; those without any are left out. `sections` are the ones
 * with a section of their own in the menu, by its path. An API older than this page gives no `sections` and `done`.
 */
export type WaitingCounts = {
	projects: Record<string, number>;
	sections?: Record<string, Record<string, number>>;
	done?: Record<string, number>;
};
/** What a conversation came to. */
export type ConversationResult = "agreed" | "declined" | "no_reply";
/** Until there is a result, the API tells the state by the messages that were sent and received. */
export type ConversationState = "draft" | "waiting" | "failed" | "answered" | ConversationResult;
export type MessageStatus = "draft" | "sent" | "delivered" | "read" | "failed";
/** `out` is from us to the contact, `in` is the contact's answer. */
export type Direction = "out" | "in";
/** A thread with one contact in one channel. Domovoi keeps it and sends nothing itself. */
export type Conversation = {
	id: string;
	contact: {id: string; name: string};
	project: {id: string; name: string} | null;
	/** What it is about; an API older than this page gives none. */
	deal?: {id: string; identifier: string; title: string} | null;
	channel: Channel;
	subject: string;
	state: ConversationState;
	creator: User;
	messageCount: number;
	/** The text is cut. */
	lastMessage: {direction: Direction; status: MessageStatus | null; text: string} | null;
	/** When the contact was last written to and when it last answered. */
	sentAt: string | null;
	repliedAt: string | null;
	createdAt: string;
	updatedAt: string;
};
export type Message = {
	id: string;
	conversationId: string;
	direction: Direction;
	/** Only a message to the contact has one. */
	status: MessageStatus | null;
	body: string;
	/** When it was sent or received; a draft has none. */
	sentAt: string | null;
	/** Who wrote it down here. */
	author: User;
	createdAt: string;
	editedAt: string | null;
	/** An API older than this page gives none. */
	files?: Attachment[];
};
/** Without `sentAt` it is now. */
/** `files`: ids of files sent without an issue and of files of issues; a change replaces the whole list. */
export type MessageInput = {direction: Direction; status?: MessageStatus; body: string; sentAt?: string; files?: string[]};
export type ConversationFilter = {
	contact?: string;
	deal?: string;
	project?: string;
	channel?: string;
	state?: string;
	q?: string;
	offset?: number;
};

export type ActivityKind =
	| "created"
	| "title"
	| "description"
	| "status"
	| "priority"
	| "assignee"
	| "labels"
	| "project"
	| "parent"
	| "due_date"
	| "stage"
	| "version"
	| "light"
	| "blockers"
	| "requires"
	| "role"
	| "client";
export type Activity = {
	id: string;
	actor: User;
	createdAt: string;
	kind: ActivityKind;
	from: string | null;
	to: string | null;
};

export type RunCommit = {
	repo: string;
	sha: string;
	subject: string;
	/** Its page on GitHub, once it is pushed. */
	url: string | null;
	/** All the files and lines of the commit: `files` may be cut. */
	fileCount: number;
	added: number;
	deleted: number;
	/** Lines are null for a file that is not a text. */
	files: {path: string; added: number | null; deleted: number | null}[];
};
/** A run of an agent on an issue. */
export type IssueRun = {
	id: string;
	agent: User;
	kind: string;
	startedAt: string;
	endedAt: string;
	ok: boolean;
	tokens: number;
	/** The last comment the agent left in the run. */
	commentId: string | null;
	/** null: the app does not know them. */
	commits: RunCommit[] | null;
};

export type WorkspaceRef = {id: string; slug: string; name: string};
export type Me = {
	user: User;
	/** Runs the whole site: the first account, on the hosted site the role `admin` in its sign-in service. An API older than this page gives none. */
	admin?: boolean;
	/** People run this server themselves: sign-in by password, no plans. */
	selfHosted?: boolean;
	workspaces: (WorkspaceRef & {role: Role})[];
};
/** Anonymous statistics of a server of one's own; `report` is the whole of what goes to Domovoi once a day. */
export type Telemetry = {enabled: boolean; sent: string | null; report: Record<string, unknown>};
/** `latest` is only a version newer than the server's; `known` is false when the check failed; without `button` it takes `command`. */
export type ServerUpdate = {
	version: string;
	known: boolean;
	latest: string | null;
	state: "idle" | "running" | "failed";
	button: boolean;
	command: string;
};
export type OwnServer = {
	installation: string;
	version: string;
	firstDay: string;
	lastDay: string;
	people: number;
	issues: number;
	/** The rest is for the last 30 days. */
	issuesCreated: number;
	issuesCompleted: number;
	runs: number;
	tokens: number;
};
export type OwnServerModel = {agent: string; model: string; servers: number; runs: number; failed: number; tokens: number};
/** `account` is the connected Telegram (`@name`), null without one; not `available` without a bot on the server. */
export type TelegramSettings = {available: boolean; account: string | null; enabled: boolean};

/** A bot of the workspace that posts to its channels; the name and the username are empty until the first check. */
export type TelegramBot = {
	id: string;
	username: string;
	name: string;
	state: "checking" | "ok" | "invalid";
	/** Why it does not work, or why it does not hear of new channels. */
	error: string;
	createdAt: string;
};
export type TelegramChannelKind = "channel" | "supergroup" | "group";
export type TelegramChannelState = "checking" | "ok" | "no_rights" | "left" | "missing";
export type TelegramChannel = {
	id: string;
	botId: string;
	chatId: number | null;
	/** What it was added by: `@name`, a link or a chat number. */
	handle: string;
	kind: TelegramChannelKind;
	title: string;
	/** Empty for a private one. */
	username: string;
	rights: {post: boolean; edit: boolean; delete: boolean; pin: boolean};
	state: TelegramChannelState;
	error: string;
	projectId: string | null;
	checkedAt: string | null;
	/** Subscribers by the last daily count; null before the first. */
	members: number | null;
	/** The channel's discussion group: none, the bot is not in it, or comments come in. */
	discussion: "none" | "missing" | "ok";
};
/** `configured`: the server can keep tokens; `autopublish`: projects whose posts agents publish without a check. */
export type TelegramSetup = {configured: boolean; bots: TelegramBot[]; channels: TelegramChannel[]; autopublish: string[]};

export type PostStage = "draft" | "review" | "scheduled" | "published" | "failed";
export type MediaKind = "photo" | "video" | "animation" | "document" | "audio";
export type PostMedia = {attachmentId: string; kind: MediaKind; spoiler: boolean};
export type PostPoll = {
	question: string;
	options: string[];
	multiple: boolean;
	/** The right answer from zero: a quiz. */
	correct: number | null;
	explanation: string;
};
export type PostButton = {text: string; url: string};
export type PostContent = {
	/** Telegram HTML. */
	text: string;
	/** Files of this issue, up to 10. */
	media: PostMedia[];
	poll: PostPoll | null;
	/** Rows of link buttons. */
	buttons: PostButton[][];
	silent: boolean;
	/** Cannot be forwarded or saved. */
	protect: boolean;
	pin: boolean;
	captionAbove: boolean;
	/** The preview of the first link of a text without media. */
	linkPreview: "auto" | "off" | "above";
};
export type PostTarget = {
	channelId: string;
	title: string;
	username: string;
	state: "pending" | "sending" | "sent" | "failed" | "deleting" | "deleted";
	/** The message, once it is out. */
	url: string;
	error: string;
	sentAt: string | null;
	editedAt: string | null;
	/** A change of the published post has not reached the message yet. */
	editPending: boolean;
	/** By emoji, most first; a custom one is `custom:<id>`, paid ones are `paid`. Counted since the bot hears them. */
	reactions: Record<string, number>;
	/** Comments in the channel's discussion group. */
	comments: number;
};
/** A subscriber's comment under a post; `replyTo`: the comment it answers, null for the post itself. */
export type PostComment = {
	channelId: string;
	messageId: number;
	replyTo: number | null;
	author: string;
	text: string;
	sentAt: string;
	editedAt: string | null;
};
export type Post = {
	issueId: string;
	identifier: string;
	title: string;
	project: {id: string; name: string} | null;
	stage: PostStage;
	/** null: as soon as it is accepted. */
	publishAt: string | null;
	/** A person let agents publish this post without a check. */
	autopublish: boolean;
	/** Agents may publish it themselves: by `autopublish` or by its project. */
	selfPublish: boolean;
	approvedBy: User | null;
	approvedAt: string | null;
	content: PostContent;
	targets: PostTarget[];
	createdBy: User;
	createdAt: string;
	updatedAt: string;
};
export type PostInput = {
	/** The fields that are left out stay as they are. */
	content?: Partial<PostContent>;
	/** Replaces the channels. */
	channelIds?: string[];
	publishAt?: string | null;
	/** People only. */
	autopublish?: boolean;
};
export type PostAction = "submit" | "approve" | "return" | "retry" | "unpublish";
export type PostFilter = {projectId?: string; stage?: PostStage; from?: string; to?: string};
/** `new…` is for the last 7 days. */
export type AdminOverview = {
	people: number;
	newPeople: number;
	workspaces: number;
	newWorkspaces: number;
	issues: number;
	newIssues: number;
	agents: number;
	onlineComputers: number;
};
export type AdminPerson = {
	id: string;
	/** Empty until the person gives one. */
	name: string;
	accountId: string;
	createdAt: string;
	workspaces: {name: string; slug: string; role: "owner" | "member"}[];
};
/** Runs of agents added up: all of them, or those of a project, an agent, a kind of work or a workspace. */
export type RunGroup = {
	/** null: runs without a project. For a kind of work, its code. */
	id: string | null;
	name: string | null;
	runs: number;
	tokens: number;
	/** Runs that ended well. */
	succeeded: number;
	/** How long a run takes on average. */
	avgMs: number;
};
/** Runs of one agent on one model with one effort at one kind of work. */
export type ModelGroup = Pick<RunGroup, "runs" | "tokens" | "succeeded" | "avgMs"> & {
	kind: string;
	agentId: string;
	agent: string;
	/** null: the app did not tell it yet. */
	model: string | null;
	/** null: not recorded, or chosen by the agent's program. */
	effort: string | null;
	/** How many different issues the runs were of. */
	issues: number;
	/** The average of the evaluations, 0 to 10; null without any. */
	score: number | null;
	evaluations: number;
};
/** The largest by tokens first. */
export type RunStats = {
	total: RunGroup;
	projects: RunGroup[];
	agents: RunGroup[];
	kinds: RunGroup[];
	/** Not in older APIs. */
	map?: TokenCell[];
};
/** What one kind of work in one project took; without a project are analyses and runs of deleted projects. */
export type TokenCell = {projectId: string | null; project: string | null; kind: string; runs: number; tokens: number};
/** The load of a computer in one minute, in percent. */
export type PulsePoint = {
	at: string;
	cpu: number;
	memory: number;
	/** null: the system does not tell. */
	gpu: number | null;
	programs: {job: string; program: string}[];
};
/** A day of the calendar of runs, `YYYY-MM-DD` in the zone of the browser. */
export type RunDay = {day: string; runs: number; tokens: number};
/** One finished run on the timeline. */
export type EndedRun = {
	/** DOM-12, DOM-12#2 for a part of a 3D model, the id of an analysis. */
	issue: string;
	/** null: the issue is gone, or the run was of an analysis. */
	title: string | null;
	kind: string;
	project: string | null;
	agentId: string;
	agent: string;
	startedAt: string;
	endedAt: string;
	ok: boolean;
	tokens: number;
};
/** Where an ordinary issue agents worked on is now; `returned` is closed too, but after the work had come back. */
export type IssueOutcome = "accepted" | "returned" | "waiting" | "open" | "canceled";
export type WorkedIssue = {
	identifier: string;
	title: string;
	project: string | null;
	/** Whose good run was the last one. */
	agentId: string;
	agent: string;
	outcome: IssueOutcome;
	/** The average of the last review, 0 to 10; null without any. */
	score: number | null;
	/** Of all the work on the issue, before the period too. */
	tokens: number;
	ms: number;
};
/** What the admin sees of a person: workspaces instead of projects. */
export type PersonRunStats = {total: RunGroup; workspaces: RunGroup[]; agents: RunGroup[]; kinds: RunGroup[]};
export type PersonRuns = {
	id: string;
	name: string;
	accountId: string;
	runs: number;
	tokens: number;
	succeeded: number;
	avgMs: number;
};
export type AdminWorkspace = {
	id: string;
	name: string;
	slug: string;
	createdAt: string;
	owners: string[];
	people: number;
	agents: number;
	issues: number;
	/** When an issue was last created or changed. */
	activeAt: string | null;
};
export type Bootstrap = {
	workspace: WorkspaceRef & {key: string; archive: ArchiveTerms};
	role: Role;
	viewer: User;
	/** By position: the columns of the board. */
	statuses: Status[];
	members: Member[];
	/** Once per person, even when they wrote many comments. */
	appearances?: Record<string, Appearance>;
	labels: Label[];
	projects: Project[];
	/** Ids of the projects the viewer keeps at the top of the menu. An API older than this page gives none. */
	pinned?: string[];
};
export type Invite = {id: string; createdAt: string; expiresAt: string; createdBy: User};
export type ApiKey = {id: string; prefix: string; createdAt: string; lastUsedAt: string | null};
export type Agent = User & {createdAt: string; keys: ApiKey[]};
export type ServiceName = "elevenlabs" | "gemini" | "tripo" | "meshy" | "scenario";
export type ServiceBudget = {
	budget: number;
	perProject: number;
	perIssue: number;
	perCall: number;
	/** The limits are off: agents spend while the account has credits. */
	unlimited: boolean;
	/** What the owner wants made with the service; the rest agents make without it. */
	purpose: string;
};
export type ServiceRun = {
	id: string;
	service: ServiceName;
	agentId: string;
	issue: string;
	project: string | null;
	operation: string;
	cost: number;
	createdAt: string;
};
export type AgentService = ServiceBudget & {
	service: ServiceName;
	limit: number;
	used: number;
	reserved: number;
	agentIds: string[];
};
export type ServiceList = {
	services: AgentService[];
	history: ServiceRun[];
	configured: boolean;
	tripoConfigured: boolean;
	meshyConfigured: boolean;
};
/** Services the owner connects by signing in to the provider rather than with a key. */
export type LoginService = "tripo" | "meshy";
export type ServiceInvite = {name: string; slug: string; owner: string};

/** How agents work in the workspace. The tray app follows it; folders and paths are set in the app. */
export type StepKind = "groom" | "work" | "review";
export type StepWho = "lead" | "performer" | "checker";
/** One step of the way of issues through the statuses: in `statusId` somebody of the team does `kind`, then the issue goes to `toId`. */
export type PathStep = {
	kind: StepKind;
	statusId: string;
	/** Whom of the team the step is for; `performer` is whoever the issue is for. */
	who: StepWho;
	/** Who that is in the workspace now, if anybody. For `work` it is the agent the status belongs to. */
	agentId: string | null;
	/** Work: where the app moves the issue as the agent starts; `null` — it stays. */
	progressId: string | null;
	toId: string;
	/** Review: where work below the checker's bar goes. */
	returnId: string | null;
};
/** Issues and their comments, 3D models of a set or a game build, other 3D models, and the rest by name. */
export type PauseWork = "issues" | "videos" | "articles" | "models" | "assets" | "builds" | "analyses";
/** A pause of all agent work, of a project, of a kind of work or of one issue: at most one of the three is set. */
export type Pause = {
	id: string;
	projectId: string | null;
	work: PauseWork | null;
	issue: {id: string; identifier: string; title: string} | null;
	/** Runs started before the pause are stopped; otherwise they finish. */
	stop: boolean;
	/** When it ends by itself; `null` — when somebody resumes the work. */
	until: string | null;
	createdAt: string;
};
/** Nothing of the three: all work. `issue` is an identifier such as DOM-12. */
export type PauseInput = {projectId?: string; work?: PauseWork; issue?: string; stop: boolean; until: string | null};
export type Automation = {
	/** All work is paused. */
	paused: boolean;
	/** The pauses in force, oldest first. */
	pauses: Pause[];
	maxParallel: number;
	/** `null` is no limit. */
	maxPerProject: number | null;
	maxRunsPerDay: number | null;
	/** Slots for heavy programs on one computer: game engines without a window, Blender, builds. One may take several. */
	maxHeavy: number;
	/** The app sets the number of slots by the load of the computer instead. */
	heavyAuto: boolean;
	/** Minutes one heavy program may run before the app stops it. */
	heavyMinutes: number;
	/** The app starts no new runs and heavy programs while the memory of the computer runs short. */
	memoryGuard: boolean;
	/** Every agent of the workspace. An empty model, effort or mode is the default of the agent's program. */
	agents: {
		id: string;
		enabled: boolean;
		model: string;
		effort: string;
		mode: string;
		/** Who does its issues while its subscription limit is used up; `null` leaves them waiting. */
		fallbackId: string | null;
	}[];
	/** The projects agents work in. */
	projects: string[];
	/** The projects whose issues are finished only in the main branch on the server. */
	pushMain: string[];
	/** The way of issues through the statuses. The API lays it, nobody sets it. */
	path: PathStep[];
	/** It is what the statuses the workspace has now give; `false` — one from before, or a status has been added since. */
	usualPath: boolean;
	/** The main computer: it takes the projects not given to another one, and analyses without a project. */
	computerId: string | null;
	/** The projects given to a computer by name. */
	projectComputers: Record<string, string>;
	/** The computers that work on a project next to the one it is given to. Absent from older APIs. */
	projectHelpers: Record<string, string[]>;
};
export type Skill = "lead" | "artist" | "modeller" | "animator" | "checker" | "developer" | "sound" | "writer" | "researcher" | "sales" | "custom";
/** Who does the work of a role: the agent and the model it does it on; an empty one is its own. */
export type Hand = {agentId: string};
export type RoleInput = {
	name: string;
	/** When to give work to it: the lead chooses by these words. */
	summary: string;
	/** How it works; `null` is the standard text of its skill, which changes with updates. */
	craft: string | null;
	/** What the owner adds to it. */
	instructions: string;
	enabled: boolean;
	hands: Hand[];
	/** `null`: a person accepts what the role makes for 3D models. */
	autoAccept: AutoAccept | null;
	/** Ids of uploaded files its agents work by on 3D models. */
	files: string[];
	/** Whom it may ask, where the owner has changed the standard; left out, it stays. */
	asks?: AskRule[];
};
/** Whether a role may ask another: `ask`, a person decides each time; `free`, by itself, up to `max` things for one issue. */
export type AskRule = {roleId: string; mode: "no" | "ask" | "free"; max: number};
/** What an agent has asked another role for. */
export type RoleRequest = {
	id: string;
	state: "asked" | "granted" | "declined";
	role: {id: string; name: string; skill: Skill};
	items: {title: string; task: string}[];
	/** What came of it, once granted. */
	issues: (IssueBrief & {model: boolean})[];
};
/** A role of the workspace, or of one project: its own one, or its version of the workspace's role `baseId`. */
export type TeamRole = Omit<RoleInput, "files"> & {files: StageFile[]; id: string; projectId: string | null; baseId: string | null; skill: Skill; createdAt: string};
export type Roles = {
	roles: TeamRole[];
	standards: Record<Skill, string>;
	/** Who may ask whom until the owner changes it; what is not here is `no`. Absent from older APIs. */
	askStandards?: (Omit<AskRule, "roleId"> & {from: Skill; to: Skill})[];
};
export type EvaluationCriteria = Record<"model" | "video" | "video_check" | "build", {name: string; check: string}[]>;
export type AutomationInput = Omit<Automation, "paused" | "pauses" | "path" | "usualPath">;
export type AgentReport = {
	id: string;
	/** The agent's program is on the computer. */
	installed: boolean;
	/** What it can be set to; the first mode is the default one. */
	modes: string[];
	efforts: string[];
	models: string[];
	/** What the program starts with when no model or effort is set; empty when its settings do not say. Absent from older apps. */
	defaultModel?: string;
	defaultEffort?: string;
	/** Identifiers of the issues it is working on. */
	running: string[];
	/** Its subscription limit is used up, and it takes no work until then. Absent from older apps. */
	limit?: AgentLimit | null;
};
/** `known` is false when nobody says when the limit resets: the agent only tries again then. */
export type AgentLimit = {until: string; known: boolean};
/** The owner's rules for agents. `text`: the common ones, the standard text while `custom` is false; `projects`: those that have their own. */
export type AgentRules = {custom: boolean; text: string; standard: string; projects: Record<string, string>};
export type ComputerOs = "macos" | "windows" | "linux";
/** What the app has found out about the hardware; an empty text is what the system does not tell. `memory` is in bytes. */
export type ComputerSpecs = {osVersion: string; arch: string; cpu: string; cores: number; memory: number; gpu: string};
/** A computer with the tray app and what the app last told about it. */
export type Computer = {
	id: string;
	name: string;
	/** `null`: the app is too old to tell. */
	os: ComputerOs | null;
	main: boolean;
	version: string;
	analyses?: boolean;
	marketAnalysis?: boolean;
	decisionAnalysis?: boolean;
	optionalDomain?: boolean;
	analysisAttachments?: boolean;
	/** The app gives a report with a chosen agent to that agent only. */
	analysisAgent?: boolean;
	/** It can show what it is doing now and take commands. */
	live?: boolean;
	/** It takes measurements of projects. */
	measurements?: boolean;
	/** It can share a project with other computers. */
	leases?: boolean;
	agents: AgentReport[];
	/** The projects that have a folder there. */
	projects: string[];
	/** Since when this computer alone takes no work; `null`: it is not paused. Absent from older APIs. */
	pausedAt?: string | null;
	/** What agents are told of this computer. Absent from older APIs. */
	notes?: string;
	/** `null`: the app is too old to tell. Absent from older APIs. */
	specs?: ComputerSpecs | null;
	/** What an owner says it has, such as a game engine with its version. Absent from older APIs. */
	tags?: string[];
	/** `null`: signed in and has not reported yet. */
	reportedAt: string | null;
	online: boolean;
};

/** A computer that builds releases, as it is now. */
export type ShipmentComputer = {id: string; name: string; online: boolean};
/** What the project's file `.domovoi/release.json` says at the last pushed commit. */
export type ShipmentPlan = {
	commit: Commit & {at: string};
	/** Where it can go; the first one is the usual. Empty when there is only one place. */
	channels: string[];
	/** `check` starts after all the others; `computer` is null when none can build for the system. */
	targets: {name: string; os: ComputerOs; check: boolean; computer: ShipmentComputer | null}[];
	/** What is wrong with the file; there are no targets then. */
	error: string | null;
};
export type ShipmentTarget = {
	id: string;
	name: string;
	os: ComputerOs;
	check: boolean;
	computer: ShipmentComputer | null;
	/** `approval`: the owner has not allowed these commands on that computer yet. */
	state: "waiting" | "approval" | "running" | "done" | "failed" | "stopped";
	/** The command that runs, from 1; 0 before the first one. */
	step: number;
	steps: number;
	note: string;
	/** What the commands told of their result, such as the number of the build. */
	outputs: Record<string, string>;
	startedAt: string | null;
	finishedAt: string | null;
};
export type Shipment = {
	id: string;
	projectId: string;
	channel: string | null;
	commit: Commit;
	creator: User;
	createdAt: string;
	state: "running" | "done" | "failed" | "stopped";
	targets: ShipmentTarget[];
};
export type ProjectShipments = {plan: ShipmentPlan | null; shipments: Shipment[]};
/** What the project's file `.domovoi/build.json` says at the last pushed commit. */
export type BranchCommit = {sha: string; at: string; subject: string};
/** A line beside the main branch: a branch, or the work on an issue that has left none. */
export type Branch = {
	id: string;
	name: string | null;
	issue: {identifier: string; title: string} | null;
	state: "working" | "waiting" | "open" | "merged";
	/** Who works on the issue now, or did last. */
	agent: User | null;
	/** The only computer that has it; null: it is on the server. */
	computer: ShipmentComputer | null;
	/** Where it left the main branch; null: before what is shown. */
	from: string | null;
	mergedAt: string | null;
	ahead: number;
	behind: number;
	/** Files that cannot be merged without a person; null: not known. */
	conflicts: string[] | null;
	total: number;
	/** The last ones, from new to old. */
	commits: BranchCommit[];
};
/** `branch`: the id of the line that brought it. */
export type MainCommit = BranchCommit & {landedAt: string; tag: string | null; branch: string | null};
export type ProjectBranches = {
	/** `reached`: the git server answered. null: no computer has told of the branches. */
	read: {at: string; reached: boolean; computer: ShipmentComputer} | null;
	main: string;
	commits: MainCommit[];
	branches: Branch[];
};

export type TestBuildPlan = {
	commit: Commit & {at: string};
	/** `computers`: those that can make the build. */
	builds: {name: string; os: ComputerOs; computers: ShipmentComputer[]}[];
	/** What is wrong with the file; there are no builds then. */
	error: string | null;
};
/** `statusId`: `null` means only by hand; `builds`: the name of a build → the computers that get it. */
export type TestBuildRule = {statusId: string | null; builds: Record<string, string[]>};
/** The way of a result to a computer. `ready`: the computer listens for it; `received` is in bytes. */
export type TestBuildCopy = {
	state: "waiting" | "ready" | "done";
	received: number;
	note: string;
	finishedAt: string | null;
	computer: ShipmentComputer;
};
export type TestBuild = {
	id: string;
	projectId: string;
	name: string;
	/** `approval`: the owner has not allowed these commands on that computer yet. */
	state: "waiting" | "approval" | "running" | "done" | "failed" | "stopped";
	commit: Commit | null;
	computer: ShipmentComputer | null;
	step: number;
	steps: number;
	note: string;
	/** Bytes of the result. */
	size: number;
	createdAt: string;
	startedAt: string | null;
	finishedAt: string | null;
	issues: {identifier: string; title: string}[];
	copies: TestBuildCopy[];
};
export type ProjectTestBuilds = {plan: TestBuildPlan | null; rule: TestBuildRule | null; builds: TestBuild[]};

export type IssueFilter = {
	offset?: number;
	project?: string[];
	status?: string[];
	statusType?: StatusType[];
	assignee?: string[];
	label?: string[];
	priority?: number[];
	parent?: string;
	/** Whom the issues are for; those of its deals too. */
	contact?: string;
	deal?: string;
	q?: string;
	limit?: number;
};

export type IssueInput = {
	goal?: boolean;
	evaluateProject?: boolean;
	measure?: boolean;
	title: string;
	description?: string;
	statusId?: string;
	priority?: Priority;
	assigneeId?: string | null;
	/** The id or the name of a role of the project's team. */
	role?: string | null;
	labelIds?: string[];
	projectId?: string | null;
	parentId?: string | null;
	/** Replaces the whole list. */
	blockedByIds?: string[];
	/** Systems and tags of computers; replaces the whole list. */
	requires?: string[];
	dueDate?: string | null;
	/** Whom it is for: one of the two; null in either takes the client off. */
	contactId?: string | null;
	dealId?: string | null;
};
/** An issue a batch could not change or delete, with the message of the same error for that issue alone. */
export type BatchFailure = {identifier: string; code: string; message: string};
export type IssuePatch = Partial<Omit<IssueInput, "evaluateProject" | "measure" | "goal">> & {sortOrder?: number};
export type ProjectInput = {
	name: string;
	description?: string;
	state?: ProjectState;
	type?: ProjectType | null;
	platforms?: GamePlatform[];
	engine?: GameEngine | null;
	framework?: Framework | null;
	languages?: Language[];
	repository?: string | null;
	leadId?: string | null;
	targetDate?: string | null;
} & Partial<LabelLook>;

export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		/** What exactly is wrong: numbers, names. */
		readonly details = ""
	) {
		super(message);
	}
}

/** An outside service that sends orders to a project. `name` is the folder of its handler on the computer. */
export type Integration = {name: string; origin: string; agentId: string};

/** Text for the interface: the API's own words for a rejected input, a neutral line otherwise. */
/** An AI assistant of the owner, connected through an app of its own (`desktop/assistant`) or from where it lives: neither a member
 * nor an agent. */
export type Assistant = {
	id: string;
	name: string;
	projects: string[];
	/** The site a connector lives at, "" for a program on a computer; `null` when it has the app. */
	connector: string | null;
	readOnly: boolean;
	connected: boolean;
	/** Until when the last invite can be used; `null` without one. */
	codeExpiresAt: string | null;
	lastUsedAt: string | null;
	createdAt: string;
};
export type AssistantInput = {name: string; projectIds: string[]; readOnly: boolean};

/** Who asks to connect at `/oauth/authorize`; `redirect` when there is nothing to ask the person about. */
export type ConnectorRequest =
	| {redirect: string}
	| {
			client: {name: string; host: string};
			/** It asks for no more than reading. */
			readOnly: boolean;
			/** What the same client was allowed before. */
			before: {workspace: string; name: string; projectIds: string[]; readOnly: boolean}[];
			/** Where to go when the person says no. */
			back: string;
	  };

/** Where the bugs from a project's game or site go: the app that sends them chooses nothing. */
export type BugIntake = {statusId: string; labelIds: string[]; issuedAt: string};

export function errorText(cause: unknown, fallback: string): string {
	return cause instanceof ApiError && [400, 402, 403, 404, 409, 422].includes(cause.status) && cause.message
		? [t(cause.message), cause.details].filter(Boolean).join(" ")
		: fallback;
}

let token: string | undefined;
let refreshing: Promise<void> | undefined;

async function fail(response: Response): Promise<never> {
	const body = (await response.json().catch(() => ({}))) as {code?: string; message?: string; details?: string};
	throw new ApiError(response.status, body.code || "", body.message || "", body.details);
}

/** The access token lives in memory; the refresh cookie restores it after a reload. */
export function refreshSession(): Promise<void> {
	refreshing ??= (async () => {
		const response = await fetch("/api/v1/auth/refresh", {method: "POST", cache: "no-store"});
		if (!response.ok) await fail(response);
		token = ((await response.json()) as {accessToken: string}).accessToken;
	})().finally(() => {
		refreshing = undefined;
	});
	return refreshing;
}

async function respond(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
	const headers = new Headers({Accept: "application/json"});
	if (init.body) headers.set("Content-Type", "application/json");
	if (token) headers.set("Authorization", `Bearer ${token}`);
	const response = await fetch(`/api/v1${path}`, {...init, headers, cache: "no-store"});
	if (response.status === 401 && retry && !path.startsWith("/auth/")) {
		await refreshSession();
		return respond(path, init, false);
	}
	if (!response.ok) await fail(response);
	return response;
}

/** Runs started since a moment; null — all of them. */
const sinceQuery = (since: string | null) => (since ? `?since=${enc(since)}` : "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const response = await respond(path, init);
	return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** The API caps each page at 500. A channel can have a much longer archive. */
async function allPages<T extends {id: string}>(read: (offset: number) => Promise<T[]>): Promise<T[]> {
	const items = new Map<string, T>();
	for (let offset = 0; ; offset += 500) {
		const page = await read(offset);
		const previous = items.size;
		for (const item of page) items.set(item.id, item);
		if (page.length < 500 || items.size === previous) return [...items.values()];
	}
}

const RECONNECT_MS = 3_000;
// The API writes to the stream every 20 seconds: a silent one is a lost connection.
const SILENCE_MS = 60_000;

/**
 * Calls onChange when issues or comments of the workspace change, until the returned function is called.
 * Each connection starts with a call too, for what changed while there was none. Not an EventSource:
 * that one cannot send the access token.
 */
export function followChanges(ws: string, onChange: () => void, onAppearance: () => void): () => void {
	let stopped = false;
	let reconnect = false;
	let connection = new AbortController();
	const follow = async () => {
		while (!stopped) {
			connection = new AbortController();
			const {signal} = connection;
			const abort = () => connection.abort();
			let silence = setTimeout(abort, SILENCE_MS);
			try {
				const response = await respond(`/workspaces/${encodeURIComponent(ws)}/events`, {signal});
				if (reconnect) onAppearance();
				reconnect = true;
				const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
				let buffer = "";
				for (;;) {
					const {done, value} = await reader.read();
					if (done) break;
					clearTimeout(silence);
					silence = setTimeout(abort, SILENCE_MS);
					const events = (buffer + value).split("\n\n");
					buffer = events.pop() ?? "";
					if (events.includes("data: appearance")) onAppearance();
					if (events.includes("data: changed")) onChange();
				}
			} catch (cause) {
				// Signed out or no longer in the workspace: a new connection would not help.
				if (cause instanceof ApiError && [400, 401, 403, 404].includes(cause.status)) return;
			} finally {
				clearTimeout(silence);
			}
			if (!stopped) await new Promise(resolve => setTimeout(resolve, RECONNECT_MS));
		}
	};
	void follow();
	return () => {
		stopped = true;
		connection.abort();
	};
}

const send = (method: string, value?: unknown): RequestInit => ({
	method,
	body: value === undefined ? undefined : JSON.stringify(value),
});

const enc = encodeURIComponent;
/** The API names its metrics in English. */
const namedMetrics = (project: ProjectMeasurements): ProjectMeasurements => ({
	...project,
	metrics: project.metrics.map(metric => ({...metric, name: t(metric.name)})),
});

export function issueQuery(filter: IssueFilter | ConversationFilter): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(filter)) {
		if (value === undefined || value === "") continue;
		for (const item of Array.isArray(value) ? value : [value]) query.append(key, String(item));
	}
	const text = query.toString();
	return text ? `?${text}` : "";
}

const articlePath = (ws: string, identifier: string) => `/workspaces/${enc(ws)}/articles/${enc(identifier)}`;
const knowledgePath = (ws: string, project: string) => `/workspaces/${enc(ws)}/projects/${enc(project)}/knowledge`;
const blogPath = (ws: string, project: string) => `/workspaces/${enc(ws)}/projects/${enc(project)}/blog`;
const modelPath = (ws: string, identifier: string) => `/workspaces/${enc(ws)}/models/${enc(identifier)}`;
const dealPath = (ws: string, identifier: string) => `/workspaces/${enc(ws)}/deals/${enc(identifier)}`;
const dealFormPath = (ws: string, project: string) => `/workspaces/${enc(ws)}/projects/${enc(project)}/deal-form`;
const videoPath = (ws: string, identifier: string) => `/workspaces/${enc(ws)}/videos/${enc(identifier)}`;

/** Sends one part of a file to the storage by its signed link: a dropped connection is tried again. */
async function sendPart(link: string, part: Blob, signal: AbortSignal) {
	for (let left = 3; ; left--) {
		try {
			const response = await fetch(link, {method: "PUT", body: part, signal});
			if (response.ok) return;
			throw new Error(`storage ${response.status}`);
		} catch (cause) {
			if (signal.aborted || left === 1) throw cause;
			await new Promise(resolve => setTimeout(resolve, 1000));
		}
	}
}

/** The file goes straight to the storage in parts; onProgress gets the share sent, 0 to 1. Returns what the API made of it. */
async function upload<T>(
	path: string,
	file: File,
	onProgress: (share: number) => void,
	signal: AbortSignal,
	about?: {language?: string; use?: KnowledgeUse}
): Promise<T> {
	const {upload} = await request<{upload: {id: string; partSize: number; parts: string[]}}>(path, {
		...send("POST", {fileName: file.name, size: file.size, ...about}),
		signal,
	});
	for (const [index, link] of upload.parts.entries()) {
		const start = index * upload.partSize;
		await sendPart(link, file.slice(start, start + upload.partSize), signal);
		onProgress((index + 1) / upload.parts.length);
	}
	return request<T>(`${path}/${upload.id}/complete`, send("POST"));
}

export const api = {
	async exchange(projectCode: string, code: string) {
		const result = await request<{accessToken: string}>("/auth/oauth/exchange", send("POST", {projectCode, code}));
		token = result.accessToken;
	},
	/** Only on a server of one's own. */
	async login(email: string, password: string) {
		const result = await request<{accessToken: string}>("/auth/login", send("POST", {email, password}));
		token = result.accessToken;
	},
	/** `invite` is the token of an invite to a workspace: without one a server does not take new people. */
	async register(email: string, password: string, invite: string) {
		const result = await request<{accessToken: string}>("/auth/register", send("POST", {email, password, invite}));
		token = result.accessToken;
	},
	changePassword: (current: string, password: string) => request<void>("/me/password", send("PUT", {current, password})),
	async logout() {
		await request<void>("/auth/logout", send("POST", {}));
		token = undefined;
	},

	me: () => request<Me>("/me"),
	rename: (name: string) => request<{user: User}>("/me", send("PATCH", {name})),
	saveAppearance: (look: Appearance) => request<Appearance>("/me/appearance", send("PUT", look)),
	telegram: () => request<TelegramSettings>("/me/telegram"),
	/** A one-time link to the bot: pressing Start there connects it. */
	connectTelegram: () => request<{url: string}>("/me/telegram", send("POST")),
	setTelegram: (enabled: boolean) => request<TelegramSettings>("/me/telegram", send("PATCH", {enabled})),
	disconnectTelegram: () => request<void>("/me/telegram", send("DELETE")),
	billing: () => request<Billing>("/me/billing"),
	/** The page where the person pays. */
	checkout: (input: Checkout) => request<{url: string}>("/me/billing", send("POST", input)),
	stopRenewal: () => request<void>("/me/billing", send("DELETE")),
	/** Only on a server of one's own, for its admin. */
	serverUpdate: () => request<ServerUpdate>("/admin/update"),
	updateServer: () => request<void>("/admin/update", send("POST")),
	telemetry: () => request<Telemetry>("/admin/telemetry"),
	setTelemetry: (enabled: boolean) => request<void>("/admin/telemetry", send("PUT", {enabled})),
	/** Only on domovoi.jourloy.com: what the servers of other people report. */
	adminServers: () => request<{servers: OwnServer[]; models: OwnServerModel[]}>("/admin/servers"),
	adminOverview: () => request<{overview: AdminOverview}>("/admin/overview"),
	adminPeople: (q: string, offset: number) =>
		request<{people: AdminPerson[]; total: number}>(`/admin/people?q=${enc(q)}&offset=${offset}`),
	adminWorkspaces: (q: string, offset: number) =>
		request<{workspaces: AdminWorkspace[]; total: number}>(`/admin/workspaces?q=${enc(q)}&offset=${offset}`),
	adminRuns: (since: string | null) => request<{people: PersonRuns[]}>(`/admin/runs${sinceQuery(since)}`),
	adminPersonRuns: (id: string, since: string | null) =>
		request<{stats: PersonRunStats}>(`/admin/people/${enc(id)}/runs${sinceQuery(since)}`),
	runStats: (ws: string, since: string | null) =>
		request<{stats: RunStats}>(`/workspaces/${enc(ws)}/runs/stats${sinceQuery(since)}`),
	/** The best scores of a kind of work first. An empty project or label is any. */
	runModels: (ws: string, choice: {since: string | null; project: string; label: string}) => {
		const query = new URLSearchParams(Object.entries(choice).flatMap(([key, value]) => (value ? [[key, value]] : [])));
		return request<{models: ModelGroup[]}>(`/workspaces/${enc(ws)}/runs/models?${query}`);
	},
	runDays: (ws: string, since: string, zone: string) =>
		request<{days: RunDay[]}>(`/workspaces/${enc(ws)}/runs/days?since=${enc(since)}&zone=${enc(zone)}`),
	/** Runs that went on between the moments, at most two days apart. */
	runsBetween: (ws: string, from: string, to: string) =>
		request<{runs: EndedRun[]}>(`/workspaces/${enc(ws)}/runs?from=${enc(from)}&to=${enc(to)}`),
	/** Issues agents worked on since the moment, the latest first; null for all time. */
	workedIssues: (ws: string, since: string | null) =>
		request<{issues: WorkedIssue[]}>(`/workspaces/${enc(ws)}/runs/issues${since ? `?since=${enc(since)}` : ""}`),

	createWorkspace: (input: {name: string; slug: string; key: string}) =>
		request<{workspace: WorkspaceRef}>("/workspaces", send("POST", input)),
	bootstrap: (ws: string) => request<Bootstrap>(`/workspaces/${enc(ws)}`),
	renameWorkspace: (ws: string, name: string) =>
		request<{workspace: WorkspaceRef}>(`/workspaces/${enc(ws)}`, send("PATCH", {name})),

	setRole: (ws: string, userId: string, role: "owner" | "member") =>
		request<{member: Member}>(`/workspaces/${enc(ws)}/members/${enc(userId)}`, send("PATCH", {role})),
	removeMember: (ws: string, userId: string) =>
		request<void>(`/workspaces/${enc(ws)}/members/${enc(userId)}`, send("DELETE")),
	invites: (ws: string) => request<{invites: Invite[]}>(`/workspaces/${enc(ws)}/invites`),
	createInvite: (ws: string) =>
		request<{invite: {id: string; token: string; expiresAt: string}}>(`/workspaces/${enc(ws)}/invites`, send("POST")),
	revokeInvite: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/invites/${enc(id)}`, send("DELETE")),
	invite: (token: string) => request<{workspace: {slug: string; name: string}; expiresAt: string}>(`/invites/${enc(token)}`),
	acceptInvite: (token: string) => request<{workspace: WorkspaceRef}>(`/invites/${enc(token)}/accept`, send("POST")),

	createStatus: (ws: string, input: {name: string; type: StatusType}) =>
		request<{status: Status}>(`/workspaces/${enc(ws)}/statuses`, send("POST", input)),
	updateStatus: (ws: string, id: string, input: {name?: string; type?: StatusType; position?: number}) =>
		request<{status: Status}>(`/workspaces/${enc(ws)}/statuses/${enc(id)}`, send("PATCH", input)),
	deleteStatus: (ws: string, id: string, moveTo?: string) =>
		request<void>(`/workspaces/${enc(ws)}/statuses/${enc(id)}`, send("DELETE", moveTo ? {moveTo} : {})),

	createLabel: (ws: string, input: Pick<Label, "name"> & Partial<LabelLook>) =>
		request<{label: Label}>(`/workspaces/${enc(ws)}/labels`, send("POST", input)),
	updateLabel: (ws: string, id: string, change: Partial<Omit<Label, "id">>) =>
		request<{label: Label}>(`/workspaces/${enc(ws)}/labels/${enc(id)}`, send("PATCH", change)),
	deleteLabel: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/labels/${enc(id)}`, send("DELETE")),

	createProject: (ws: string, input: ProjectInput & {build?: BuildSetup}) =>
		request<{project: Project}>(`/workspaces/${enc(ws)}/projects`, send("POST", input)),
	analyses: (ws: string) => request<{analyses: AnalysisSummary[]}>(`/workspaces/${enc(ws)}/analyses`),
	analysis: (ws: string, id: string) => request<Analysis>(`/workspaces/${enc(ws)}/analyses/${enc(id)}`),
	/** Without `agentId` any enabled agent takes each stage. */
	createAnalysis: (ws: string, brief: AnalysisRequest, attachmentIds: string[] = [], agentId?: string) =>
		request<{id: string}>(
			`/workspaces/${enc(ws)}/analyses`,
			send("POST", {...brief, ...(attachmentIds.length > 0 && {attachmentIds}), ...(agentId && {agentId})})
		),
	/** `null` — any enabled agent. A report that failed goes on from the stage it failed at. */
	setAnalysisAgent: (ws: string, id: string, agentId: string | null) =>
		request<Analysis>(`/workspaces/${enc(ws)}/analyses/${enc(id)}/agent`, send("PUT", {agentId})),
	deleteAnalysis: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/analyses/${enc(id)}`, send("DELETE")),
	build: (ws: string, identifier: string) => request<{build: Build}>(`/workspaces/${enc(ws)}/builds/${enc(identifier)}`),
	reviewBuild: (ws: string, build: Build, action: "approve" | "revise", note?: string) =>
		request<{build: Build}>(
			`/workspaces/${enc(ws)}/builds/${enc(build.identifier)}`,
			send("POST", {revision: build.revision, action, note})
		),
	/** A person's own files take the place of what the artist drew. */
	replaceReferences: (ws: string, build: Build, files: string[]) =>
		request<{build: Build}>(
			`/workspaces/${enc(ws)}/builds/${enc(build.identifier)}`,
			send("POST", {revision: build.revision, action: "references", files})
		),
	/** The author has opened the finished project. */
	seeBuild: (ws: string, identifier: string) =>
		request<void>(`/workspaces/${enc(ws)}/builds/${enc(identifier)}/seen`, send("PUT")),
	saveBuildAgents: (ws: string, identifier: string, agents: BuildAgents) =>
		request<{build: Build}>(`/workspaces/${enc(ws)}/builds/${enc(identifier)}/agents`, send("PUT", agents)),
	project: (ws: string, id: string) => request<{project: Project}>(`/workspaces/${enc(ws)}/projects/${enc(id)}`),
	updateProject: (ws: string, id: string, input: Partial<ProjectInput>) =>
		request<{project: Project}>(`/workspaces/${enc(ws)}/projects/${enc(id)}`, send("PATCH", input)),
	deleteProject: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}`, send("DELETE")),
	archive: (ws: string) => request<Archive>(`/workspaces/${enc(ws)}/archive`),
	setArchiveTerms: (ws: string, terms: ArchiveTerms) =>
		request<void>(`/workspaces/${enc(ws)}/archive/terms`, send("PUT", terms)),
	archiveProject: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}/archive`, send("PUT")),
	waiting: (ws: string) => request<WaitingCounts>(`/workspaces/${enc(ws)}/waiting`),
	stopped: (ws: string) => request<{issues: StoppedIssue[]}>(`/workspaces/${enc(ws)}/stopped`),
	/** Starts the agents of these issues again; those that have not stopped are skipped. */
	retryStopped: (ws: string, ids: string[]) =>
		request<void>(`/workspaces/${enc(ws)}/stopped/retry`, send("POST", {ids})),
	pinProject: (ws: string, id: string, pinned: boolean) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}/pin`, send(pinned ? "PUT" : "DELETE")),
	restore: (ws: string, kind: ArchiveKind, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/archive/${kind}/${enc(id)}`, send("DELETE")),
	projectStats: (ws: string, id: string, around?: string) =>
		request<ProjectStats>(`/workspaces/${enc(ws)}/projects/${enc(id)}/stats${around ? "?around=" + enc(around) : ""}`),
	/** The last one first; those by `criteria` can be compared. */
	assessments: (ws: string, id: string) =>
		request<{criteria: string[]; assessments: Assessment[]}>(
			`/workspaces/${enc(ws)}/projects/${enc(id)}/assessments`
		),
	videoAnalytics: (ws: string, id: string) => request<Analytics>(`/workspaces/${enc(ws)}/projects/${enc(id)}/analytics`),
	importUtm: (ws: string, id: string, report: {start: string; end: string; csv: string}) =>
		request<{matched: number}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/utm`, send("PUT", report)),
	services: (ws: string) => request<ServiceList>(`/workspaces/${enc(ws)}/services`),
	checkService: (ws: string, service: ServiceName) =>
		request<void>(`/workspaces/${enc(ws)}/services/${service}/check`, send("POST")),
	/** `null` for a service that does not tell its balance. */
	serviceBalance: (ws: string, service: ServiceName) =>
		request<{balance: number | null}>(`/workspaces/${enc(ws)}/services/${service}/balance`),
	saveService: (ws: string, service: ServiceName, settings: ServiceBudget & {key?: string; limit: number; agentIds: string[]}) =>
		request<void>(`/workspaces/${enc(ws)}/services/${service}`, send("PUT", settings)),
	removeService: (ws: string, service: ServiceName) =>
		request<void>(`/workspaces/${enc(ws)}/services/${service}`, send("DELETE")),
	loginStart: (ws: string, service: LoginService) =>
		request<{url: string; state: string}>(`/workspaces/${enc(ws)}/services/${service}/start`, send("POST")),
	loginConnect: (ws: string, service: LoginService, state: string, code: string) =>
		request<void>(`/workspaces/${enc(ws)}/services/${service}/connect`, send("POST", {state, code})),
	loginInvite: (ws: string, service: LoginService) =>
		request<{token: string}>(`/workspaces/${enc(ws)}/services/${service}/invite`, send("POST")),
	loginPreview: (service: LoginService, token: string) =>
		request<ServiceInvite>(`/connections/${service}/preview`, send("POST", {token})),
	loginGuestStart: (service: LoginService, token: string) =>
		request<{url: string; state: string; proof: string}>(`/connections/${service}/start`, send("POST", {token})),
	loginGuestConnect: (service: LoginService, proof: string, state: string, code: string) =>
		request<void>(`/connections/${service}/connect`, send("POST", {proof, state, code})),
	telegramSetup: (ws: string) => request<TelegramSetup>(`/workspaces/${enc(ws)}/telegram`),
	addTelegramBot: (ws: string, token: string) =>
		request<TelegramBot>(`/workspaces/${enc(ws)}/telegram/bots`, send("POST", {token})),
	checkTelegramBot: (ws: string, id: string) =>
		request<TelegramBot>(`/workspaces/${enc(ws)}/telegram/bots/${enc(id)}/check`, send("POST")),
	/** Its channels go with it. */
	removeTelegramBot: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/telegram/bots/${enc(id)}`, send("DELETE")),
	/** `handle`: `@name`, a `t.me/name` link or a chat number. */
	addTelegramChannel: (ws: string, botId: string, handle: string) =>
		request<TelegramChannel>(`/workspaces/${enc(ws)}/telegram/channels`, send("POST", {botId, handle})),
	moveTelegramChannel: (ws: string, id: string, projectId: string | null) =>
		request<TelegramChannel>(`/workspaces/${enc(ws)}/telegram/channels/${enc(id)}`, send("PATCH", {projectId})),
	checkTelegramChannel: (ws: string, id: string) =>
		request<TelegramChannel>(`/workspaces/${enc(ws)}/telegram/channels/${enc(id)}/check`, send("POST")),
	removeTelegramChannel: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/telegram/channels/${enc(id)}`, send("DELETE")),
	setAutopublish: (ws: string, projectId: string, autopublish: boolean) =>
		request<void>(`/workspaces/${enc(ws)}/telegram/projects/${enc(projectId)}`, send("PUT", {autopublish})),
	/** Out of the archive, by `publishAt` and then by creation. */
	posts: (ws: string, filter: PostFilter = {}) => {
		const query = new URLSearchParams(Object.entries(filter).flatMap(([key, value]) => (value ? [[key, value]] : []))).toString();
		return request<{posts: Post[]}>(`/workspaces/${enc(ws)}/posts${query ? `?${query}` : ""}`);
	},
	/** A new issue with its post. */
	createPost: (
		ws: string,
		input: PostInput & {title?: string; description?: string; projectId?: string | null; assigneeId?: string | null}
	) => request<{identifier: string; post: Post}>(`/workspaces/${enc(ws)}/posts`, send("POST", input)),
	post: (ws: string, identifier: string) => request<Post>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post`),
	/** Changes the post of a post issue; an ordinary issue gets none (409). */
	savePost: (ws: string, identifier: string, input: PostInput) =>
		request<Post>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post`, send("PUT", input)),
	deletePost: (ws: string, identifier: string) =>
		request<void>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post`, send("DELETE")),
	/** A new issue with a draft of the same post, its channels and copies of its files. */
	repeatPost: (ws: string, identifier: string) =>
		request<{identifier: string; post: Post}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post/repeat`, send("POST", {})),
	postComments: (ws: string, identifier: string) =>
		request<{comments: PostComment[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post/comments`),
	/** `publishAt` only with `approve`; null — at once. */
	postAction: (ws: string, identifier: string, action: PostAction, publishAt?: string | null) =>
		request<Post>(
			`/workspaces/${enc(ws)}/issues/${enc(identifier)}/post/${action}`,
			send("POST", publishAt === undefined ? undefined : {publishAt})
		),
	youtubeChannels: (ws: string) => request<ChannelList>(`/workspaces/${enc(ws)}/channels`),
	youtubeStart: (ws: string, projectId: string | null) =>
		request<{url: string; state: string}>(`/workspaces/${enc(ws)}/channels/start${projectId ? `?projectId=${enc(projectId)}` : ""}`, send("POST")),
	youtubeConnect: (ws: string, state: string, code: string) =>
		request<{id: string}>(`/workspaces/${enc(ws)}/channels/connect`, send("POST", {state, code})),
	youtubeEdit: (ws: string, id: string, language: string, projectId?: string | null) =>
		request<void>(`/workspaces/${enc(ws)}/channels/${enc(id)}`, send("PATCH", {language, projectId})),
	youtubeDisconnect: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/channels/${enc(id)}`, send("DELETE")),
	youtubeSync: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/channels/${enc(id)}/sync`, send("POST")),
	youtubeUploads: (ws: string, id: string) => request<{uploads: YoutubeUpload[]}>(`/workspaces/${enc(ws)}/channels/${enc(id)}/uploads`),
	youtubeSelection: (ws: string, id: string, projectId: string) =>
		request<{uploads: YoutubeSelection[]}>(`/workspaces/${enc(ws)}/channels/${enc(id)}/uploads?projectId=${enc(projectId)}`),
	saveYoutubeSelection: (ws: string, id: string, input: {projectId: string; add: string[]; remove: string[]}) =>
		request<void>(`/workspaces/${enc(ws)}/channels/${enc(id)}/uploads`, send("PATCH", input)),
	/** Without `key` the saved one stays, `null` removes it. */
	connectStats: (ws: string, id: string, platform: StatPlatform, input: {game: string; key?: string | null}) =>
		request<ProjectStats>(`/workspaces/${enc(ws)}/projects/${enc(id)}/stats/${platform}`, send("PUT", input)),
	disconnectStats: (ws: string, id: string, platform: StatPlatform) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}/stats/${platform}`, send("DELETE")),
	integration: (ws: string, id: string) =>
		request<{integration: Integration | null}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/integration`),
	/** Connects a service or replaces its settings, always with a new key; the key comes only here. */
	connectIntegration: (ws: string, id: string, input: Integration) =>
		request<{integration: Integration; token: string}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/integration`, send("POST", input)),
	disconnectIntegration: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}/integration`, send("DELETE")),
	bugIntake: (ws: string, id: string) =>
		request<{intake: BugIntake | null}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/intake`),
	/** Turns the intake on or replaces its link; the token comes only here. */
	openBugIntake: (ws: string, id: string) =>
		request<{intake: BugIntake; token: string}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/intake`, send("POST")),
	saveBugIntake: (ws: string, id: string, input: {statusId?: string; labelIds?: string[]}) =>
		request<{intake: BugIntake}>(`/workspaces/${enc(ws)}/projects/${enc(id)}/intake`, send("PATCH", input)),
	closeBugIntake: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(id)}/intake`, send("DELETE")),

	issues: (ws: string, filter: IssueFilter) =>
		allPages(async offset => {
			const query = issueQuery({...filter, limit: 500, offset});
			return (await request<{issues: Issue[]}>(`/workspaces/${enc(ws)}/issues${query}`)).issues;
		}),
	/** The first issues that match: to choose one from. */
	findIssues: async (ws: string, filter: IssueFilter) =>
		(await request<{issues: Issue[]}>(`/workspaces/${enc(ws)}/issues${issueQuery({...filter, limit: 50})}`)).issues,
	createIssue: (ws: string, input: IssueInput) => request<{issue: Issue}>(`/workspaces/${enc(ws)}/issues`, send("POST", input)),
	issue: (ws: string, identifier: string) =>
		request<{issue: Issue; children: IssueBrief[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}`),
	updateIssue: (ws: string, identifier: string, patch: IssuePatch) =>
		request<{issue: Issue}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}`, send("PATCH", patch)),
	/** The viewer has opened the issue. */
	seeIssue: (ws: string, identifier: string) =>
		request<void>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/seen`, send("PUT")),
	seeIssues: (ws: string, ids: string[]) => request<void>(`/workspaces/${enc(ws)}/issues/seen`, send("PUT", {ids})),
	dismissQuestion: (ws: string, identifier: string) =>
		request<{issue: Issue}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/question`, send("DELETE")),
	decideRequest: (ws: string, identifier: string, id: string, allow: boolean) =>
		request<{requests: RoleRequest[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/requests/${enc(id)}`, send("POST", {allow})),
	deleteIssue: (ws: string, identifier: string) =>
		request<void>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}`, send("DELETE")),
	/** Many changes and deletions in one request: an issue that fails is in `failed`, the others are saved. */
	batchIssues: (ws: string, input: {update?: ({identifier: string} & IssuePatch)[]; delete?: string[]}) =>
		request<{issues: Issue[]; failed: BatchFailure[]}>(`/workspaces/${enc(ws)}/issues/batch`, send("POST", input)),
	recurrences: (ws: string) => request<{recurrences: Recurrence[]}>(`/workspaces/${enc(ws)}/recurrences`),
	createRecurrence: (ws: string, input: RecurrenceInput) =>
		request<{recurrence: Recurrence}>(`/workspaces/${enc(ws)}/recurrences`, send("POST", input)),
	saveRecurrence: (ws: string, id: string, input: RecurrenceInput) =>
		request<{recurrence: Recurrence}>(`/workspaces/${enc(ws)}/recurrences/${enc(id)}`, send("PUT", input)),
	deleteRecurrence: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/recurrences/${enc(id)}`, send("DELETE")),
	measurements: (ws: string) => request<{projects: MeasuredProject[]}>(`/workspaces/${enc(ws)}/measurements`),
	projectMeasurements: (ws: string, id: string) =>
		request<ProjectMeasurements>(`/workspaces/${enc(ws)}/projects/${enc(id)}/measurements`).then(namedMetrics),
	setBaseline: (ws: string, id: string, measurementId: string | null) =>
		request<ProjectMeasurements>(`/workspaces/${enc(ws)}/projects/${enc(id)}/measurements/baseline`, send("PUT", {measurementId})).then(namedMetrics),
	deleteMeasurement: (ws: string, id: string, measurementId: string) =>
		request<ProjectMeasurements>(`/workspaces/${enc(ws)}/projects/${enc(id)}/measurements/${enc(measurementId)}`, send("DELETE")).then(namedMetrics),
	shipments: (ws: string, project: string) =>
		request<ProjectShipments>(`/workspaces/${enc(ws)}/projects/${enc(project)}/shipments`),
	createShipment: (ws: string, project: string, input: {sha: string; channel: string | null; targets: string[]}) =>
		request<ProjectShipments>(`/workspaces/${enc(ws)}/projects/${enc(project)}/shipments`, send("POST", input)),
	stopShipment: (ws: string, id: string) =>
		request<ProjectShipments>(`/workspaces/${enc(ws)}/shipments/${enc(id)}/stop`, send("POST")),
	retryShipment: (ws: string, id: string) =>
		request<ProjectShipments>(`/workspaces/${enc(ws)}/shipments/${enc(id)}/retry`, send("POST")),
	shipmentLog: (ws: string, id: string, target: string) =>
		request<{log: string}>(`/workspaces/${enc(ws)}/shipments/${enc(id)}/targets/${enc(target)}/log`),
	branches: (ws: string, project: string) =>
		request<ProjectBranches>(`/workspaces/${enc(ws)}/projects/${enc(project)}/branches`),
	testBuilds: (ws: string, project: string) =>
		request<ProjectTestBuilds>(`/workspaces/${enc(ws)}/projects/${enc(project)}/test-builds`),
	issueTestBuilds: (ws: string, identifier: string) =>
		request<{builds: TestBuild[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/test-builds`),
	setTestBuilds: (ws: string, project: string, rule: TestBuildRule) =>
		request<ProjectTestBuilds>(`/workspaces/${enc(ws)}/projects/${enc(project)}/test-builds`, send("PUT", rule)),
	createTestBuild: (ws: string, project: string, name: string) =>
		request<ProjectTestBuilds>(`/workspaces/${enc(ws)}/projects/${enc(project)}/test-builds`, send("POST", {name})),
	stopTestBuild: (ws: string, id: string) =>
		request<ProjectTestBuilds>(`/workspaces/${enc(ws)}/test-builds/${enc(id)}/stop`, send("POST")),
	testBuildLog: (ws: string, id: string) => request<{log: string}>(`/workspaces/${enc(ws)}/test-builds/${enc(id)}/log`),
	activity: (ws: string, identifier: string) =>
		request<{activity: Activity[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/activity`),

	issueRuns: (ws: string, identifier: string) =>
		request<{runs: IssueRun[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/runs`),

	attachments: (ws: string, identifier: string) =>
		request<{attachments: Attachment[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/attachments`),
	/** Without an issue the file waits for a new issue, analysis or message. */
	uploadAttachment: (
		ws: string,
		identifier: string | null,
		file: File,
		onProgress: (share: number) => void,
		signal: AbortSignal
	) =>
		upload<{attachment: Attachment}>(
			`/workspaces/${enc(ws)}${identifier ? `/issues/${enc(identifier)}` : ""}/attachments`,
			file,
			onProgress,
			signal
		),

	comments: (ws: string, identifier: string) =>
		request<{comments: Comment[]}>(`/workspaces/${enc(ws)}/issues/${enc(identifier)}/comments`),
	createComment: (ws: string, identifier: string, body: string, parentId?: string) =>
		request<{comment: Comment}>(
			`/workspaces/${enc(ws)}/issues/${enc(identifier)}/comments`,
			send("POST", parentId ? {body, parentId} : {body})
		),
	updateComment: (ws: string, id: string, body: string) =>
		request<{comment: Comment}>(`/workspaces/${enc(ws)}/comments/${enc(id)}`, send("PATCH", {body})),
	deleteComment: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/comments/${enc(id)}`, send("DELETE")),

	contacts: (ws: string, project: string, q: string, offset = 0) =>
		request<{contacts: Contact[]; total: number}>(`/workspaces/${enc(ws)}/contacts${issueQuery({project, q, offset})}`),
	createContact: (ws: string, input: ContactInput & {projectId: string}) =>
		request<{contact: Contact}>(`/workspaces/${enc(ws)}/contacts`, send("POST", input)),
	contact: (ws: string, id: string, project: string | undefined) =>
		request<{contact: Contact}>(`/workspaces/${enc(ws)}/contacts/${enc(id)}${issueQuery({project})}`),
	updateContact: (ws: string, id: string, input: ContactInput) =>
		request<{contact: Contact}>(`/workspaces/${enc(ws)}/contacts/${enc(id)}`, send("PATCH", input)),
	unlinkContact: (ws: string, projectId: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(projectId)}/contacts/${enc(id)}`, send("DELETE")),

	deals: (ws: string, filter: {project: string; contact?: string}) =>
		request<{deals: Deal[]}>(`/workspaces/${enc(ws)}/deals${issueQuery(filter)}`),
	createDeal: (ws: string, input: {projectId: string; title: string; description: string; contactId?: string; amount?: Amount | null}) =>
		request<{deal: Deal}>(`/workspaces/${enc(ws)}/deals`, send("POST", input)),
	deal: (ws: string, identifier: string) => request<{deal: Deal}>(dealPath(ws, identifier)),
	updateDeal: (ws: string, identifier: string, patch: DealPatch) =>
		request<{deal: Deal}>(dealPath(ws, identifier), send("PATCH", patch)),
	dealForm: (ws: string, project: string) => request<{form: DealForm | null}>(dealFormPath(ws, project)),
	/** Turns the form on or replaces its link; the token comes only here. */
	openDealForm: (ws: string, project: string) =>
		request<{form: DealForm; token: string}>(dealFormPath(ws, project), send("POST")),
	saveDealForm: (ws: string, project: string, input: {ownerId: string | null}) =>
		request<{form: DealForm}>(dealFormPath(ws, project), send("PATCH", input)),
	closeDealForm: (ws: string, project: string) => request<void>(dealFormPath(ws, project), send("DELETE")),

	conversations: (ws: string, filter: ConversationFilter & {project: string}) =>
		request<{conversations: Conversation[]; total: number}>(`/workspaces/${enc(ws)}/conversations${issueQuery(filter)}`),
	createConversation: (
		ws: string,
		input: {contactId: string; dealId?: string; channel: Channel; subject: string; projectId: string; message: MessageInput}
	) => request<{conversation: Conversation}>(`/workspaces/${enc(ws)}/conversations`, send("POST", input)),
	conversation: (ws: string, id: string) =>
		request<{conversation: Conversation; messages: Message[]}>(`/workspaces/${enc(ws)}/conversations/${enc(id)}`),
	updateConversation: (
		ws: string,
		id: string,
		patch: {subject?: string; result?: ConversationResult | null}
	) => request<{conversation: Conversation}>(`/workspaces/${enc(ws)}/conversations/${enc(id)}`, send("PATCH", patch)),
	deleteConversation: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/conversations/${enc(id)}`, send("DELETE")),
	addMessage: (ws: string, conversationId: string, input: MessageInput) =>
		request<{message: Message}>(`/workspaces/${enc(ws)}/conversations/${enc(conversationId)}/messages`, send("POST", input)),
	updateMessage: (ws: string, id: string, patch: Partial<Omit<MessageInput, "direction">>) =>
		request<{message: Message}>(`/workspaces/${enc(ws)}/messages/${enc(id)}`, send("PATCH", patch)),
	deleteMessage: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/messages/${enc(id)}`, send("DELETE")),

	videoWorkflows: (ws: string) => request<{workflows: VideoWorkflow[]}>(`/workspaces/${enc(ws)}/video-workflows`),
	saveVideoWorkflow: (ws: string, projectId: string, input: VideoWorkflowInput) =>
		request<{workflow: VideoWorkflow}>(`/workspaces/${enc(ws)}/video-workflows/${enc(projectId)}`, send("PUT", input)),
	videos: (ws: string, projectId: string) =>
		allPages(async offset => {
			const path = `/workspaces/${enc(ws)}/videos?project=${enc(projectId)}`;
			return (await request<{videos: Video[]}>(offset ? `${path}&offset=${offset}` : path)).videos;
		}),
	createVideo: (
		ws: string,
		input: {
			projectId: string;
			title: string;
			idea?: string;
			publishAt?: string | null;
			format?: VideoFormat;
			youtube?: {channelId: string; youtubeId: string};
		}
	) => request<{video: Video}>(`/workspaces/${enc(ws)}/videos`, send("POST", input)),
	video: (ws: string, identifier: string) => request<{video: Video}>(videoPath(ws, identifier)),
	updateVideo: (ws: string, identifier: string, patch: VideoPatch) =>
		request<{video: Video}>(videoPath(ws, identifier), send("PATCH", patch)),
	submitVideo: (ws: string, identifier: string) =>
		request<{video: Video}>(`${videoPath(ws, identifier)}/submit`, send("POST")),
	/** A version is accepted by its id: one that came while the page was open is not accepted unseen. */
	acceptVideo: (ws: string, identifier: string, versionId?: string) =>
		request<{video: Video}>(`${videoPath(ws, identifier)}/accept`, send("POST", {versionId})),
	returnVideo: (ws: string, identifier: string, comment: string) =>
		request<{video: Video}>(`${videoPath(ws, identifier)}/return`, send("POST", {comment})),
	/** `posts`: the publications there are that get a translation, with its language. */
	localizeVideo: (
		ws: string,
		identifier: string,
		input: {language: string; languages: string[]; posts: Record<string, string>; comment: string}
	) => request<{video: Video}>(`${videoPath(ws, identifier)}/localize`, send("POST", input)),
	publishPost: (ws: string, identifier: string, post: string, input: {url: string | null} | {channelId: string; youtubeId: string}) =>
		request<{video: Video}>(`${videoPath(ws, identifier)}/posts/${enc(post)}/published`, send("PUT", input)),
	unpublishPost: (ws: string, identifier: string, post: string) =>
		request<{video: Video}>(`${videoPath(ws, identifier)}/posts/${enc(post)}/published`, send("DELETE")),
	uploadVersion: (
		ws: string,
		identifier: string,
		file: File,
		onProgress: (share: number) => void,
		signal: AbortSignal,
		language?: string
	) => upload<{video: Video}>(`${videoPath(ws, identifier)}/versions`, file, onProgress, signal, {language}),
	/** The file gets into a stage when the workflow is saved with its id. */
	uploadStageFile: (
		ws: string,
		projectId: string,
		file: File,
		onProgress: (share: number) => void,
		signal: AbortSignal
	) =>
		upload<{file: StageFile}>(
			`/workspaces/${enc(ws)}/video-workflows/${enc(projectId)}/files`,
			file,
			onProgress,
			signal
		),

	models: (ws: string, projectId: string) =>
		request<{models: Model[]}>(`/workspaces/${enc(ws)}/models?project=${enc(projectId)}&reference=false`),
	references: (ws: string, projectId: string) =>
		request<{models: Model[]}>(`/workspaces/${enc(ws)}/models?project=${enc(projectId)}&reference=true`),
	createModel: (ws: string, input: {projectId: string; title: string; description: string; isAnimation?: boolean; isSet?: boolean; isReference?: boolean; performerId?: string} & Partial<AssetOrder>) =>
		request<{model: Model}>(`/workspaces/${enc(ws)}/models`, send("POST", input)),
	model: (ws: string, identifier: string) => request<{model: Model}>(modelPath(ws, identifier)),
	updateModel: (ws: string, identifier: string, patch: {title?: string; description?: string; performerId?: string | null} & Partial<AssetOrder>) =>
		request<{model: Model}>(modelPath(ws, identifier), send("PATCH", patch)),
	submitModel: (ws: string, identifier: string) =>
		request<{model: Model}>(`${modelPath(ws, identifier)}/submit`, send("POST")),
	acceptModel: (ws: string, identifier: string, versionId: string, order?: AssetOrder) =>
		request<{model: Model}>(`${modelPath(ws, identifier)}/accept`, send("POST", {versionId, ...order})),
	returnModel: (ws: string, identifier: string, comment: string) =>
		request<{model: Model}>(`${modelPath(ws, identifier)}/return`, send("POST", {comment})),
	turnReference: (ws: string, identifier: string, input: ReferenceTurn) =>
		request<void>(`${modelPath(ws, identifier)}/turn`, send("POST", input)),
	createVariant: (ws: string, identifier: string, input: {title: string; description: string}) =>
		request<{model: Model}>(`${modelPath(ws, identifier)}/variant`, send("POST", input)),
	undoModel: (ws: string, identifier: string, to: ModelStage) =>
		request<{model: Model}>(`${modelPath(ws, identifier)}/undo`, send("POST", {to})),

	articles: (ws: string, projectId: string) =>
		request<{articles: ArticleBrief[]}>(`/workspaces/${enc(ws)}/articles?project=${enc(projectId)}`),
	/** `start` hands the topic to agents at once; otherwise it waits as an idea. */
	createArticle: (ws: string, input: {projectId: string; topic: string; start: boolean} & ArticleSettings) =>
		request<{article: Article}>(`/workspaces/${enc(ws)}/articles`, send("POST", input)),
	article: (ws: string, identifier: string) => request<{article: Article}>(articlePath(ws, identifier)),
	updateArticle: (ws: string, identifier: string, patch: Partial<ArticleSettings & {topic: string}>) =>
		request<{article: Article}>(articlePath(ws, identifier), send("PATCH", patch)),
	saveArticleText: (ws: string, identifier: string, text: ArticleText) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/versions`, send("POST", text)),
	setArticleCover: (ws: string, identifier: string, cover: {attachmentId: string | null; alt: string}) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/cover`, send("PUT", cover)),
	submitArticle: (ws: string, identifier: string) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/submit`, send("POST")),
	acceptArticle: (ws: string, identifier: string, versionId: string) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/accept`, send("POST", {versionId})),
	/** `to` is the stage that has to be done again. */
	returnArticle: (ws: string, identifier: string, comment: string, to: ArticleStage) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/return`, send("POST", {comment, to})),
	undoArticle: (ws: string, identifier: string, to: ArticleStage) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/undo`, send("POST", {to})),
	/** Without a time it goes to the blog now. */
	publishArticle: (ws: string, identifier: string, at?: string) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/publish`, send("POST", {at})),
	/** Puts the publication off, and takes away what the blog has already. */
	withdrawArticle: (ws: string, identifier: string) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/publish`, send("DELETE")),
	/** The person has published it themselves. */
	finishArticle: (ws: string, identifier: string) =>
		request<{article: Article}>(`${articlePath(ws, identifier)}/finish`, send("POST")),

	knowledge: (ws: string, project: string) => request<{items: KnowledgeItem[]}>(knowledgePath(ws, project)),
	addKnowledge: (ws: string, project: string, input: {kind: "link" | "note"; use: KnowledgeUse; title: string; body: string}) =>
		request<{items: KnowledgeItem[]}>(knowledgePath(ws, project), send("POST", input)),
	updateKnowledge: (ws: string, project: string, id: string, patch: {use?: KnowledgeUse; title?: string; body?: string}) =>
		request<{items: KnowledgeItem[]}>(`${knowledgePath(ws, project)}/${enc(id)}`, send("PATCH", patch)),
	removeKnowledge: (ws: string, project: string, id: string) =>
		request<void>(`${knowledgePath(ws, project)}/${enc(id)}`, send("DELETE")),
	uploadKnowledge: (ws: string, project: string, file: File, use: KnowledgeUse, onProgress: (share: number) => void, signal: AbortSignal) =>
		upload<{items: KnowledgeItem[]}>(`${knowledgePath(ws, project)}/files`, file, onProgress, signal, {use}),

	blog: (ws: string, project: string) => request<{blog: Blog | null}>(blogPath(ws, project)),
	/** With a kind it also makes the issue an agent connects the blog by. The key is shown once. */
	connectBlog: (ws: string, project: string, kind?: "new" | "own") =>
		request<{blog: Blog; secret: string}>(blogPath(ws, project), send("POST", {kind})),
	saveBlogAddress: (ws: string, project: string, address: string) =>
		request<{blog: Blog}>(blogPath(ws, project), send("PUT", {address})),
	disconnectBlog: (ws: string, project: string) => request<void>(blogPath(ws, project), send("DELETE")),

	automation: (ws: string) =>
		request<{automation: Automation | null; computer: Computer | null; computers: Computer[]; criteria?: EvaluationCriteria}>(
			`/workspaces/${enc(ws)}/automation`
		),
	renameComputer: (ws: string, id: string, name: string) =>
		request<void>(`/workspaces/${enc(ws)}/computers/${enc(id)}`, send("PATCH", {name})),
	pauseComputer: (ws: string, id: string, paused: boolean) =>
		request<void>(`/workspaces/${enc(ws)}/computers/${enc(id)}`, send("PATCH", {paused})),
	saveComputerNotes: (ws: string, id: string, notes: string) =>
		request<void>(`/workspaces/${enc(ws)}/computers/${enc(id)}`, send("PATCH", {notes})),
	saveComputerTags: (ws: string, id: string, tags: string[]) =>
		request<void>(`/workspaces/${enc(ws)}/computers/${enc(id)}`, send("PATCH", {tags})),
	roles: (ws: string) => request<Roles>(`/workspaces/${enc(ws)}/roles`),
	createRole: (ws: string, input: RoleInput & {projectId: string | null; baseId?: string; skill?: Skill}) =>
		request<{role: TeamRole}>(`/workspaces/${enc(ws)}/roles`, send("POST", input)),
	saveRole: (ws: string, id: string, input: RoleInput) =>
		request<{role: TeamRole}>(`/workspaces/${enc(ws)}/roles/${enc(id)}`, send("PUT", input)),
	deleteRole: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/roles/${enc(id)}`, send("DELETE")),
	/** The file gets to a role when the role is saved with its id. */
	uploadRoleFile: (ws: string, file: File, onProgress: (share: number) => void, signal: AbortSignal) =>
		upload<{file: StageFile}>(`/workspaces/${enc(ws)}/role-files`, file, onProgress, signal),
	/** What already waits for a person passes by the role's `autoAccept`. */
	acceptWaiting: (ws: string, id: string) =>
		request<{accepted: number; waiting: number}>(`/workspaces/${enc(ws)}/roles/${enc(id)}/accept`, send("POST")),
	rules: (ws: string) => request<AgentRules>(`/workspaces/${enc(ws)}/rules`),
	/** The rules as an agent gets them in this project on this computer. */
	rulesText: (ws: string, project: string, computer: string) => {
		const query = new URLSearchParams({...(project && {project}), ...(computer && {computer})});
		return request<{text: string}>(`/workspaces/${enc(ws)}/rules/text?${query}`);
	},
	saveRules: (ws: string, text: string) => request<void>(`/workspaces/${enc(ws)}/rules`, send("PUT", {text})),
	saveProjectRules: (ws: string, project: string, text: string) =>
		request<void>(`/workspaces/${enc(ws)}/projects/${enc(project)}/rules`, send("PUT", {text})),
	disconnectComputer: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/computers/${enc(id)}`, send("DELETE")),
	/** Asking is also what makes the app send it, so it comes a moment after the first time. */
	live: (ws: string, computer: string) =>
		request<{live: Live | null}>(`/workspaces/${enc(ws)}/computer/live?computer=${enc(computer)}`),
	/** The last day, a point a minute. */
	pulse: (ws: string, computer: string) =>
		request<{points: PulsePoint[]}>(`/workspaces/${enc(ws)}/computer/pulse?computer=${enc(computer)}`),
	commandComputer: (ws: string, computer: string, command: LiveCommand) =>
		request<void>(`/workspaces/${enc(ws)}/computer/commands?computer=${enc(computer)}`, send("POST", command)),
	saveAutomation: (ws: string, input: AutomationInput) =>
		request<{automation: Automation}>(`/workspaces/${enc(ws)}/automation`, send("PUT", input)),
	/** Issues go the usual way through the statuses the workspace has now. */
	resetPath: (ws: string) => request<void>(`/workspaces/${enc(ws)}/automation/path`, send("PUT")),
	pauseAgents: (ws: string, paused: boolean) =>
		request<void>(`/workspaces/${enc(ws)}/automation/paused`, send("PUT", {paused})),
	pauseWork: (ws: string, input: PauseInput) =>
		request<{pauses: Pause[]}>(`/workspaces/${enc(ws)}/automation/pauses`, send("POST", input)),
	resumeWork: (ws: string, id: string) =>
		request<void>(`/workspaces/${enc(ws)}/automation/pauses/${enc(id)}`, send("DELETE")),

	createConnection: (ws: string, input: {agents: string[]; challenge: string}) =>
		request<{code: string}>(`/workspaces/${enc(ws)}/connections`, send("POST", input)),
	/** `query` is what the client has come with, exactly as it was. */
	connectorRequest: (query: string) => request<ConnectorRequest>(`/connections/oauth?${query}`),
	allowConnector: (input: AssistantInput & {request: string; workspace: string}) =>
		request<{redirect: string}>("/connections/oauth", send("POST", input)),
	/** `connector`: the address to connect at without an app; `null` when the server does not know its own. */
	assistants: (ws: string) => request<{assistants: Assistant[]; connector: string | null}>(`/workspaces/${enc(ws)}/assistants`),
	/** The code of an invite comes only here and from `inviteAssistant`. */
	createAssistant: (ws: string, input: AssistantInput) =>
		request<{assistant: Assistant; code: string}>(`/workspaces/${enc(ws)}/assistants`, send("POST", input)),
	saveAssistant: (ws: string, id: string, input: AssistantInput) =>
		request<{assistant: Assistant}>(`/workspaces/${enc(ws)}/assistants/${enc(id)}`, send("PUT", input)),
	inviteAssistant: (ws: string, id: string) =>
		request<{assistant: Assistant; code: string}>(`/workspaces/${enc(ws)}/assistants/${enc(id)}/code`, send("POST")),
	removeAssistant: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/assistants/${enc(id)}`, send("DELETE")),

	agents: (ws: string) => request<{agents: Agent[]}>(`/workspaces/${enc(ws)}/agents`),
	createAgent: (ws: string, name: string) =>
		request<{agent: User; key: string}>(`/workspaces/${enc(ws)}/agents`, send("POST", {name})),
	renameAgent: (ws: string, id: string, name: string) =>
		request<{agent: User}>(`/workspaces/${enc(ws)}/agents/${enc(id)}`, send("PATCH", {name})),
	disableAgent: (ws: string, id: string) => request<void>(`/workspaces/${enc(ws)}/agents/${enc(id)}`, send("DELETE")),
	createKey: (ws: string, id: string) =>
		request<{key: string}>(`/workspaces/${enc(ws)}/agents/${enc(id)}/keys`, send("POST")),
	revokeKey: (ws: string, id: string, keyId: string) =>
		request<void>(`/workspaces/${enc(ws)}/agents/${enc(id)}/keys/${enc(keyId)}`, send("DELETE")),
};
