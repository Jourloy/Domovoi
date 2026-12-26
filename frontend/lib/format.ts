/* Wording and formatting shared by the screens. */
import type {GamePlatform, Priority, Project, ProjectState, ProjectType, Status, StatusType} from "./api";
import {perLanguage, t} from "./language";

export const PRODUCT_NAME = "Domovoi";

export const priorityNames: Record<Priority, string> = {
	get 0() { return t("No priority"); },
	get 1() { return t("Urgent"); },
	get 2() { return t("High"); },
	get 3() { return t("Medium"); },
	get 4() { return t("Low"); },
};
/** Menu order: urgent first, "No priority" last, as in the list sort. */
export const priorityOrder: Priority[] = [1, 2, 3, 4, 0];

export const statusTypeNames: Record<StatusType, string> = {
	get backlog() { return t("Backlog"); },
	get unstarted() { return t("Not started"); },
	get started() { return t("In progress"); },
	get completed() { return t("Done"); },
	get canceled() { return t("Canceled"); },
};
export const statusTypeOrder: StatusType[] = ["backlog", "unstarted", "started", "completed", "canceled"];

export const sameStatus = (a: Status, b: Status) => a.type === b.type && a.name === b.name;

/** Statuses in the order of work: the same name and type twice is one status, as in the workspace and an issue read later. */
export function mergeStatuses(statuses: Status[]): Status[] {
	return statuses
		.filter((status, index) => statuses.findIndex(other => sameStatus(other, status)) === index)
		.sort((a, b) => statusTypeOrder.indexOf(a.type) - statusTypeOrder.indexOf(b.type) || a.position - b.position);
}

/** The statuses an issue of the project can go to: an agent's only where the agent takes issues, and always the one it is in. */
export const statusesFor = (statuses: Status[], project: Pick<Project, "agentIds"> | null | undefined, current?: string): Status[] =>
	statuses.filter(status => !status.agentId || status.id === current || project?.agentIds?.includes(status.agentId));

/** In a menu the statuses of agents stand apart from the others: whether a line goes before this one. */
export const startsBlock = (status: Status, index: number, statuses: Status[]): boolean =>
	index > 0 && Boolean(status.agentId) !== Boolean(statuses[index - 1].agentId);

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
	get planned() { return t("Planned"); },
	get started() { return t("In progress"); },
	get paused() { return t("Paused"); },
	get completed() { return t("Completed"); },
	get canceled() { return t("Canceled"); },
};
export const projectStateOrder: ProjectState[] = ["planned", "started", "paused", "completed", "canceled"];

export const projectTypeNames: Record<ProjectType, string> = {get game() { return t("Game"); }, get app() { return t("App"); }, get site() { return t("Site"); }, get other() { return t("Other"); }};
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
	get browser() { return t("Browser"); },
};
/** The same order as in the API (`backend/src/projects.rs`). */
export const gamePlatformOrder = Object.keys(gamePlatformNames) as GamePlatform[];

/** "1 issue, 2 issues": forms for one and for the rest. */
export function count(value: number, [one, other]: [string, string]): string {
	return t(`{n} ${one}|{n} ${other}`, {n: value});
}

const dateFormat = perLanguage(locale => new Intl.DateTimeFormat(locale, {day: "numeric", month: "short", year: "numeric"}));
const shortDate = perLanguage(locale => new Intl.DateTimeFormat(locale, {day: "numeric", month: "short"}));
const dateTime = perLanguage(locale => new Intl.DateTimeFormat(locale, {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit", hourCycle: "h23",
}));
const relative = perLanguage(locale => new Intl.RelativeTimeFormat(locale, {numeric: "auto"}));

/** A calendar date (`YYYY-MM-DD`): the year only when it is not the current one. */
export function formatDay(day: string, now = new Date()): string {
	const [y, m, d] = day.split("-").map(Number);
	const date = new Date(y, m - 1, d);
	return (y === now.getFullYear() ? shortDate() : dateFormat()).format(date);
}

export function formatDateTime(iso: string): string {
	return dateTime().format(new Date(iso));
}

/** The calendar date of a moment, with the year. */
export function formatDate(iso: string): string {
	return dateFormat().format(new Date(iso));
}

/** "just now", "5 minutes ago", "yesterday", then a date. */
export function ago(iso: string, now = Date.now()): string {
	const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
	const abs = Math.abs(seconds);
	if (abs < 45) return t("just now");
	if (abs < 3600) return relative().format(Math.round(seconds / 60), "minute");
	if (abs < 86_400) return relative().format(Math.round(seconds / 3600), "hour");
	if (abs < 7 * 86_400) return relative().format(Math.round(seconds / 86_400), "day");
	return dateFormat().format(new Date(iso));
}

/** Today in the local time zone as `YYYY-MM-DD`. */
export function today(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "12 KB", "3.4 MB". */
export function fileSize(bytes: number): string {
	if (bytes < 1_000_000) return t("{size}\u00a0KB", {size: Math.max(1, Math.round(bytes / 1000))});
	return t("{size}\u00a0MB", {size: Math.round(bytes / 100_000) / 10});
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
