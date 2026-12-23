/* Wording and formatting shared by the screens. */
import type {GamePlatform, Priority, ProjectState, ProjectType, Status, StatusType} from "./api";

export const PRODUCT_NAME = "Domovoi";

export const priorityNames: Record<Priority, string> = {
	0: "No priority",
	1: "Urgent",
	2: "High",
	3: "Medium",
	4: "Low",
};
/** Menu order: urgent first, "No priority" last, as in the list sort. */
export const priorityOrder: Priority[] = [1, 2, 3, 4, 0];

export const statusTypeNames: Record<StatusType, string> = {
	backlog: "Backlog",
	unstarted: "Not started",
	started: "In progress",
	completed: "Done",
	canceled: "Canceled",
};
export const statusTypeOrder: StatusType[] = ["backlog", "unstarted", "started", "completed", "canceled"];

export const sameStatus = (a: Status, b: Status) => a.type === b.type && a.name === b.name;

/** Statuses in the order of work: the same name and type twice is one status, as in the workspace and an issue read later. */
export function mergeStatuses(statuses: Status[]): Status[] {
	return statuses
		.filter((status, index) => statuses.findIndex(other => sameStatus(other, status)) === index)
		.sort((a, b) => statusTypeOrder.indexOf(a.type) - statusTypeOrder.indexOf(b.type) || a.position - b.position);
}

/** The place of a status among the "started" ones of the workspace; nothing for the other types. */
export type StartedStep = {index: number; count: number};
export function startedStep(status: Status, statuses: Status[] = []): StartedStep | undefined {
	const started = statuses.filter(item => item.type === "started");
	const index = started.findIndex(item => item.id === status.id);
	return index < 0 ? undefined : {index, count: started.length};
}

/** The list goes from the last stage to the first: done on top, then review, testing… Canceled stays at the bottom. */
export function listOrder<T extends {type: StatusType}>(statuses: T[]): T[] {
	return [
		...statuses.filter(status => status.type !== "canceled").reverse(),
		...statuses.filter(status => status.type === "canceled"),
	];
}

export const projectStateNames: Record<ProjectState, string> = {
	planned: "Planned",
	started: "In progress",
	paused: "Paused",
	completed: "Completed",
	canceled: "Canceled",
};
export const projectStateOrder: ProjectState[] = ["planned", "started", "paused", "completed", "canceled"];

export const projectTypeNames: Record<ProjectType, string> = {game: "Game", app: "App", site: "Site", other: "Other"};
export const projectTypeOrder: ProjectType[] = ["game", "app", "site", "other"];

export const gamePlatformNames: Record<GamePlatform, string> = {
	steam: "Steam",
	roblox: "Roblox",
	epic: "Epic Games",
	gog: "GOG",
	itch: "itch.io",
	playstation: "PlayStation",
	xbox: "Xbox",
	nintendo: "Nintendo",
	app_store: "App Store",
	google_play: "Google Play",
	browser: "Browser",
};
/** The same order as in the API (`backend/src/projects.rs`). */
export const gamePlatformOrder = Object.keys(gamePlatformNames) as GamePlatform[];

/** "1 issue, 2 issues": forms for one and for the rest. */
export function count(value: number, [one, other]: [string, string]): string {
	return `${new Intl.NumberFormat("en-US").format(value)}\u00a0${value === 1 ? one : other}`;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {day: "numeric", month: "short", year: "numeric"});
const shortDate = new Intl.DateTimeFormat("en-US", {day: "numeric", month: "short"});
const dateTime = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit", hourCycle: "h23",
});
const relative = new Intl.RelativeTimeFormat("en-US", {numeric: "auto"});

/** A calendar date (`YYYY-MM-DD`): the year only when it is not the current one. */
export function formatDay(day: string, now = new Date()): string {
	const [y, m, d] = day.split("-").map(Number);
	const date = new Date(y, m - 1, d);
	return (y === now.getFullYear() ? shortDate : dateFormat).format(date);
}

export function formatDateTime(iso: string): string {
	return dateTime.format(new Date(iso));
}

/** The calendar date of a moment, with the year. */
export function formatDate(iso: string): string {
	return dateFormat.format(new Date(iso));
}

/** "just now", "5 minutes ago", "yesterday", then a date. */
export function ago(iso: string, now = Date.now()): string {
	const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
	const abs = Math.abs(seconds);
	if (abs < 45) return "just now";
	if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
	if (abs < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
	if (abs < 7 * 86_400) return relative.format(Math.round(seconds / 86_400), "day");
	return dateFormat.format(new Date(iso));
}

/** Today in the local time zone as `YYYY-MM-DD`. */
export function today(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "12 KB", "3.4 MB". */
export function fileSize(bytes: number): string {
	const [value, unit] = bytes < 1_000_000 ? [Math.max(1, Math.round(bytes / 1000)), "KB"] : [bytes / 1_000_000, "MB"];
	return `${new Intl.NumberFormat("en-US", {maximumFractionDigits: 1}).format(value)}\u00a0${unit}`;
}

export function initials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return "?";
	return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

/** A slug for a workspace address from its name: Latin letters, digits and hyphens. */
export function slugify(name: string): string {
	const map: Record<string, string> = {
		а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "i",
		к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
		х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
	};
	const latin = [...name.toLowerCase()].map(ch => map[ch] ?? ch).join("");
	return latin
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/g, "");
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,6}$/;

/** An issue key suggestion from the workspace name: first letters, Latin, up to three characters. */
export function issueKeyFrom(name: string): string {
	const letters = slugify(name).replace(/[^a-z0-9]/g, "").toUpperCase();
	const key = letters.replace(/^[0-9]+/, "").slice(0, 3);
	return key.length >= 2 ? key : "TASK";
}
