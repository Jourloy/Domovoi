/* Rules and wording of the video screens: stages, publication dates, timecodes in comments. */
import type {Platform, Video, VideoFormat, VideoStage, VideoVersion, VideoWorkflow, WorkStage} from "./api";
import {t} from "./language";

export const videoFormats: Record<VideoFormat, string> = {get video() { return t("Regular video"); }, get short() { return t("Shorts"); }, get stream() { return t("Live stream"); }};

export const stageNames: Record<VideoStage, string> = {
	get idea() { return t("Idea"); },
	get brief() { return t("Brief"); },
	get brief_review() { return t("Brief review"); },
	get production() { return t("Filming and editing"); },
	get video_check() { return t("Video analysis"); },
	get review() { return t("Review"); },
	get localization() { return t("Translations and texts"); },
	get publication() { return t("Publication"); },
	get published() { return t("Published"); },
};
export const stageOrder: VideoStage[] = [
	"idea",
	"brief",
	"brief_review",
	"production",
	"video_check",
	"review",
	"localization",
	"publication",
	"published",
];
export const workStages: WorkStage[] = ["brief", "brief_review", "production", "video_check", "review", "localization", "publication"];
/** An agent can evaluate a cut. A person accepts and publishes it. */
export const agentStages: WorkStage[] = ["brief", "brief_review", "production", "video_check", "localization"];
/** A check has nothing to look at without the work it checks, and a video is sent to be translated from its publication. */
export const checkedWork: Partial<Record<WorkStage, WorkStage>> = {
	brief_review: "brief",
	video_check: "review",
	review: "production",
	localization: "publication",
};

/** The stages of the project a video goes through, in their order. */
export function enabledStages(stages: {stage: WorkStage; enabled: boolean}[]): WorkStage[] {
	const on = (stage: WorkStage) => stages.some(item => item.stage === stage && item.enabled);
	return workStages.filter(stage => on(stage) && on(checkedWork[stage] ?? stage) && (stage !== "video_check" || on("production")));
}

/**
 * Where the video goes from this stage, which may have been switched off since the video came to it. To be translated
 * it goes only when a person sends it.
 */
export function nextStage(stage: VideoStage, workflow: Pick<VideoWorkflow, "stages">): VideoStage {
	if (stage === "video_check") return "review";
	const enabled = enabledStages(workflow.stages);
	const later = (item: WorkStage) => stageOrder.indexOf(item) > stageOrder.indexOf(stage);
	return enabled.find(item => item !== "localization" && later(item)) ?? "published";
}

/** One step of the way of a video as the workflow shows it. */
export type RouteStep = {at: VideoStage; text: string; by: WorkStage | null};

/** The way of a video through these stages, told step by step, with one return for corrections where there is a check. */
export function routeSteps(enabled: WorkStage[], who: (stage: WorkStage) => string | null): RouteStep[] {
	const step = (stage: WorkStage, does: string): RouteStep => {
		const name = who(stage);
		return name
			? {at: stage, text: `${name} ${does}`, by: stage}
			: {at: stage, text: t("{stage}: nobody assigned", {stage: stageNames[stage]}), by: null};
	};
	const returned = enabled.find(stage => stage === "brief_review" || stage === "video_check" || stage === "review");
	const tell: Record<WorkStage, () => RouteStep[]> = {
		brief: () => [step("brief", t("writes the brief"))],
		brief_review: () => [
			step("brief_review", t("sends the brief back with changes")),
			step("brief", t("corrects the brief")),
			step("brief_review", t("accepts the brief")),
		],
		production: () => [step("production", t("films and edits the video"))],
		video_check: () =>
			returned === "video_check"
				? [
						step("video_check", t("sends the video back with notes")),
						step("production", t("corrects the video")),
						step("video_check", t("passes the video on for review")),
					]
				: [step("video_check", t("evaluates the finished video"))],
		review: () =>
			returned === "review"
				? [
						step("review", t("sends the video back with changes")),
						step("production", t("corrects the video")),
						step("review", t("accepts the video")),
					]
				: [step("review", t("watches and accepts the video"))],
		localization: () => [step("localization", t("translates the video and writes the texts"))],
		publication: () => [step("publication", t("publishes the video"))],
	};
	return [
		{at: "idea", text: t("The author writes down the idea"), by: null},
		...enabled.flatMap(stage => tell[stage]()),
		{at: "published", text: t("The video is ready"), by: null},
	];
}

export const platformNames: Record<Platform, string> = {youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram"};
export const platformOrder: Platform[] = ["youtube", "tiktok", "instagram"];

/**
 * The file to publish: the accepted version, or its newest translation. Numbers are common, so a translation with a
 * lower one was made from a version accepted earlier.
 */
export function readyVersion<Version extends Pick<VideoVersion, "id" | "number" | "language">>(
	video: {versions: Version[]; acceptedVersionId: string | null},
	language: string | null
): Version | undefined {
	const accepted = video.versions.find(version => version.id === video.acceptedVersionId);
	if (!language || !accepted) return language ? undefined : accepted;
	return video.versions.find(version => version.language === language && version.number > accepted.number);
}

type Waiting = Pick<Video, "imported" | "stage" | "assignee" | "questionId" | "posts"> & {creator: {id: string}};

export function scheduledOnYoutube(video: Pick<Video, "posts">): boolean {
	return video.posts.some(post => post.scheduledAt);
}

export function awaitingYoutube(video: Pick<Video, "posts" | "stage">): boolean {
	return video.stage === "publication" && scheduledOnYoutube(video) && video.posts.every(post => post.publishedAt || post.scheduledAt);
}

/** The next step is the viewer's: their stage, a stage nobody answers for, their own idea, or an agent's question. */
export function waitsFor(video: Waiting, viewerId: string): boolean {
	if (video.imported) return false;
	if (video.questionId) return true;
	if (video.stage === "published" || awaitingYoutube(video)) return false;
	if (video.stage === "idea") return video.creator.id === viewerId;
	return !video.assignee || video.assignee.id === viewerId;
}

type Release = Pick<Video, "stage" | "publishAt"> & {posts: Pick<Video["posts"][number], "publishedAt" | "scheduledAt">[]};

/** Out on at least one platform: the planned date means nothing any more, even if the other platforms still wait. */
export function isOut(video: Release): boolean {
	return video.stage === "published" || video.posts.some(post => post.publishedAt);
}

/** When the video came out first, or else when it is planned to. */
export function releaseAt(video: Release): string | null {
	const dates = video.posts.flatMap(post => post.publishedAt ?? []);
	return dates.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? video.publishAt;
}

/** Another channel can still have a scheduled release after the first one has gone live. */
export function calendarDates(video: Release): string[] {
	const first = releaseAt(video);
	const scheduled = video.posts.flatMap(post => post.scheduledAt ?? []);
	return [...new Set(first ? [first, ...scheduled] : scheduled)];
}

/** The date has come, and the video is not out. */
export function isLate(video: Release, now = Date.now()): boolean {
	return !isOut(video) && video.publishAt !== null && Date.parse(video.publishAt) < now;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The local calendar date as `YYYY-MM-DD`. */
export function dayOf(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** An instant for `<input type="datetime-local">`, in the local time zone. */
export function toLocalInput(iso: string | null): string {
	if (!iso) return "";
	const date = new Date(iso);
	return `${dayOf(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
	return value ? new Date(value).toISOString() : null;
}

/** Another day at the same local time; a video without a date gets noon. */
export function moveToDay(publishAt: string | null, day: string): string {
	const time = publishAt ? toLocalInput(publishAt).slice(11) : "12:00";
	return new Date(`${day}T${time}`).toISOString();
}

/** The weeks of a month, Monday first, with the days of the neighbouring months that fill them up. */
export function monthDays(year: number, month: number): Date[] {
	const before = (new Date(year, month, 1).getDay() + 6) % 7;
	const days = new Date(year, month + 1, 0).getDate();
	const cells = Math.ceil((before + days) / 7) * 7;
	return Array.from({length: cells}, (_, index) => new Date(year, month, index - before + 1));
}

/** Seconds as `0:07` or `1:02:03`. */
export function timecode(seconds: number): string {
	const whole = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(whole / 3600);
	const minutes = Math.floor(whole / 60) % 60;
	return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(whole % 60)}`;
}

type Node = {type: string; value?: string; children?: Node[]; data?: object};

const TIMECODE = /(?<![\p{L}\p{N}:.])(v(\d{1,4}) (?:(\d{1,2}):)?(\d{1,2}):([0-5]\d))(?![\p{L}\p{N}:])/iu;

/** A remark plugin: "v2 0:07" becomes a button with the version and the second; code is left as it is. */
export function remarkTimecodes() {
	const walk = (node: Node) => {
		node.children = node.children?.flatMap(child => {
			if (child.type !== "text") {
				walk(child);
				return [child];
			}
			const nodes: Node[] = [];
			let rest = child.value!;
			for (let match = TIMECODE.exec(rest); match; match = TIMECODE.exec(rest)) {
				const [, text, version, hours = "0", minutes, seconds] = match;
				const value = `${version}:${Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)}`;
				nodes.push(
					{type: "text", value: rest.slice(0, match.index)},
					{type: "timecode", data: {hName: "button", hProperties: {value}}, children: [{type: "text", value: text}]}
				);
				rest = rest.slice(match.index + text.length);
			}
			return [...nodes, {type: "text", value: rest}];
		});
	};
	return walk;
}
