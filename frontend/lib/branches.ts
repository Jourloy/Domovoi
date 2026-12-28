import type {Branch, MainCommit, ProjectBranches} from "./api";
import {today} from "./format";
import {t} from "./language";

const DAY = 86_400_000;
/** An open branch nobody has touched for so long is probably forgotten. */
const QUIET_DAYS = 5;

export type Tone = "working" | "waiting" | "open" | "quiet" | "merged";
/** What happened to the main branch: work was merged, a version came out, or commits were made right in it. */
export type Entry =
	| {kind: "branch"; id: string; branch: Branch}
	| {kind: "release"; id: string; commit: MainCommit}
	| {kind: "direct"; id: string; commits: MainCommit[]};
export type Day = {day: string; merged: number; entries: Entry[]};

const time = (iso: string) => new Date(iso).getTime();

export const quietDays = (branch: Branch, now: number) => Math.floor((now - time(branch.commits[0].at)) / DAY);

export function toneOf(branch: Branch, now: number): Tone {
	return branch.state === "open" && quietDays(branch, now) >= QUIET_DAYS ? "quiet" : branch.state;
}

/** The work, and the branch only where nothing says what it is for. */
export const titleOf = ({issue, name}: Branch) => issue?.title ?? name ?? "";

/** What goes on now: what an agent does and what waits for a person come first, the last touched on top. */
export function openBranches(branches: Branch[], now: number): Branch[] {
	const tones: Tone[] = ["working", "waiting", "open", "quiet"];
	const rank = (branch: Branch) => tones.indexOf(toneOf(branch, now));
	return branches.filter(branch => !branch.mergedAt).sort((a, b) => rank(a) - rank(b) || time(b.commits[0].at) - time(a.commits[0].at));
}

/** How the main branch grew, by the days of the viewer, from new to old. Commits made right in it stand together at the end of their day. */
export function history({commits, branches}: Pick<ProjectBranches, "commits" | "branches">): Day[] {
	const days = new Map<string, {at: number; entry: Entry}[]>();
	const add = (iso: string, entry: Entry) => {
		const day = today(new Date(iso));
		if (!days.has(day)) days.set(day, []);
		days.get(day)!.push({at: time(iso), entry});
	};
	const direct = new Map<string, MainCommit[]>();
	const known = new Set(branches.map(branch => branch.id));
	// A version goes over the work it came out with.
	for (const commit of commits) {
		if (commit.tag) add(commit.landedAt, {kind: "release", id: commit.sha, commit});
		else if (!commit.branch || !known.has(commit.branch)) {
			const day = today(new Date(commit.landedAt));
			direct.set(day, [...(direct.get(day) ?? []), commit]);
		}
	}
	for (const branch of branches) if (branch.mergedAt) add(branch.mergedAt, {kind: "branch", id: branch.id, branch});
	for (const day of direct.keys()) if (!days.has(day)) days.set(day, []);
	return [...days]
		.sort(([a], [b]) => (a < b ? 1 : -1))
		.map(([day, items]) => {
			const entries = items.sort((a, b) => b.at - a.at).map(({entry}) => entry);
			const own = direct.get(day);
			if (own) entries.push({kind: "direct", id: day, commits: own});
			return {day, merged: entries.filter(({kind}) => kind === "branch").length, entries};
		});
}

/** The state of a branch in a few words. */
export function stateText(branch: Branch, now: number): string {
	const tone = toneOf(branch, now);
	if (tone === "working") return branch.agent ? t("{name} is working", {name: branch.agent.name}) : t("An agent is working");
	if (tone === "waiting") return t("Waits for you");
	if (tone === "merged") return t("Merged");
	if (tone === "quiet") return t("Quiet for {n} day|Quiet for {n} days", {n: quietDays(branch, now)});
	return t("Open##branch");
}
