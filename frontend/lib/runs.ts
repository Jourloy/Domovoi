/** Statistics of agent runs: what the tray app has sent to the API (`backend/src/runs.rs`). */
import type {RunCommit} from "./api";

export type Period = "today" | "week" | "month" | "all";

export const periods: {value: Period; label: string}[] = [
	{value: "today", label: "Today"},
	{value: "week", label: "7 days"},
	{value: "month", label: "30 days"},
	{value: "all", label: "All time"},
];

/** Where a period starts, as the API takes it: today from local midnight; null for all time. */
export function periodStart(period: Period, now = new Date()): string | null {
	if (period === "all") return null;
	if (period === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
	return new Date(now.getTime() - (period === "week" ? 7 : 30) * 86_400_000).toISOString();
}

/** What the tray app runs agents for. */
export const runKindNames: Record<string, string> = {
	check: "Load check",
	work: "Work on an issue",
	comment: "Reply to a comment",
	groom: "Backlog grooming",
	council: "Council",
	summary: "Council summary",
	video: "Video",
	model: "3D model",
	build: "Project build",
	analysis: "Analysis",
	evaluation: "Evaluation",
	measure: "Measurement",
};

const compact = new Intl.NumberFormat("en-US", {notation: "compact", maximumFractionDigits: 1});

/** 950, 12K, 1.5M. */
export function formatTokens(tokens: number): string {
	return compact.format(tokens);
}

/** 40 s, 12 min, 1 h 05 min. */
export function formatDuration(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${Math.max(seconds, 1)}\u00a0s`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}\u00a0min`;
	return `${Math.floor(minutes / 60)}\u00a0h ${String(minutes % 60).padStart(2, "0")}\u00a0min`;
}

/** The share of runs that ended well, in whole percent. */
export function successShare({runs, succeeded}: {runs: number; succeeded: number}): string {
	return runs ? `${Math.round((succeeded / runs) * 100)}%` : "—";
}

/** What an issue costs: all of its runs together, those that redo the work too. */
export function perIssue({runs, issues, tokens, avgMs}: {runs: number; issues: number; tokens: number; avgMs: number}) {
	return {tokens: tokens / issues, ms: (avgMs * runs) / issues};
}

/** The files a run has changed, each once: what several commits did to a file is added up. */
export function changedFiles(commits: RunCommit[]) {
	const files = new Map<string, {repo: string; path: string; added: number | null; deleted: number | null}>();
	for (const {repo, files: changed} of commits) {
		for (const {path, added, deleted} of changed) {
			const key = `${repo}/${path}`;
			const before = files.get(key);
			const sum = (a: number | null | undefined, b: number | null) => (a == null ? b : b === null ? a : a + b);
			files.set(key, {repo, path, added: sum(before?.added, added), deleted: sum(before?.deleted, deleted)});
		}
	}
	const total = (key: "fileCount" | "added" | "deleted") => commits.reduce((sum, commit) => sum + commit[key], 0);
	/** Files the app has left out of a large run. */
	const hidden = total("fileCount") - commits.reduce((sum, commit) => sum + commit.files.length, 0);
	return {files: [...files.values()], hidden, added: total("added"), deleted: total("deleted")};
}
