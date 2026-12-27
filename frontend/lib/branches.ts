import type {Branch, ProjectBranches} from "./api";
import {perLanguage, t} from "./language";

const DAY = 86_400_000;
/** An open branch nobody has touched for so long is probably forgotten. */
const QUIET_DAYS = 5;
/** At least this much is on the map, however young the project is. */
const LEAST_DAYS = 7;

/** Pixels a day, days between the marks of the axis, and how short a line may get. */
export const scales = {
	day: {px: 480, step: 1, least: 76},
	week: {px: 96, step: 1, least: 76},
	month: {px: 28, step: 7, least: 36},
} as const;
export type Scale = keyof typeof scales;

export const MAIN_Y = 62;
const LANE = 46;
/** What a line takes to leave the main branch or to come back. */
const BEND = 24;
/** Room for the words beside the lines that go on now. */
export const ASIDE = 176;
const PAD = 16;
const LETTER = 7.2;
const LABEL = 38;

export type Tone = "working" | "waiting" | "open" | "quiet" | "merged";
export type Line = {
	branch: Branch;
	tone: Tone;
	y: number;
	/** The whole way, and of a forgotten branch only what was worked on; `rest` is the time since. */
	path: string;
	rest: string | null;
	dots: number[];
	label: {text: string; x: number; end: boolean} | null;
};
export type BranchMap = {
	width: number;
	height: number;
	now: number;
	ticks: {x: number; label: string}[];
	main: {x: number; tag: string | null; shown: boolean}[];
	lines: Line[];
};

const time = (iso: string) => new Date(iso).getTime();
const day = perLanguage(locale => new Intl.DateTimeFormat(locale, {day: "numeric", month: "short"}));

export const quietDays = (branch: Branch, now: number) => Math.floor((now - time(branch.commits[0].at)) / DAY);

export function toneOf(branch: Branch, now: number): Tone {
	return branch.state === "open" && quietDays(branch, now) >= QUIET_DAYS ? "quiet" : branch.state;
}

/** The work, and the branch only where nothing says what it is for. */
export const titleOf = ({issue, name}: Branch) => (issue ? `${issue.identifier} ${issue.title}` : (name ?? ""));

const cut = (text: string) => (text.length > LABEL ? `${text.slice(0, LABEL - 1).trimEnd()}…` : text);

/** What goes on comes first, the last touched on top; then the merged ones, the last merged on top. */
export function branchOrder(branches: Branch[], now: number): Branch[] {
	const tones: Tone[] = ["working", "waiting", "open", "quiet", "merged"];
	const rank = (branch: Branch) => tones.indexOf(toneOf(branch, now));
	const at = (branch: Branch) => time(branch.mergedAt ?? branch.commits[0].at);
	return [...branches].sort((a, b) => rank(a) - rank(b) || at(b) - at(a));
}

/**
 * Where everything goes: time runs to the right up to now, the main branch is on top, and each line has the nearest lane that is
 * free. A line shorter than its bends is stretched to the left: its end, when it was merged, stays true.
 */
export function branchMap({commits, branches}: Pick<ProjectBranches, "commits" | "branches">, scale: Scale, now: number): BranchMap {
	const {px, step, least} = scales[scale];
	const oldest = Math.min(now - LEAST_DAYS * DAY, ...commits.map(commit => time(commit.landedAt)));
	const first = new Date(oldest);
	first.setHours(0, 0, 0, 0);
	const start = first.getTime();
	const x = (at: number) => PAD + (Math.max(at, start) - start) * (px / DAY);
	const nowX = Math.round(x(now));

	const ticks = [];
	// By the calendar, not by 24 hours: a clock may be put forward.
	for (const date = new Date(start); date.getTime() < now; date.setDate(date.getDate() + step)) {
		const at = x(date.getTime());
		if (nowX - at > 48) ticks.push({x: at, label: day().format(date)});
	}

	const taken: [number, number][][] = [];
	const lines = branchOrder(branches, now).map((branch): Line => {
		const tone = toneOf(branch, now);
		const merged = branch.mergedAt !== null;
		const end = merged ? x(time(branch.mergedAt!)) : nowX;
		const known = branch.from !== null && time(branch.from) >= start;
		let begin = known ? Math.min(x(time(branch.from!)), end) : 0;
		const stretched = end - begin < least;
		if (stretched) begin = Math.max(end - least, 0);

		const words = merged ? (branch.issue?.identifier ?? branch.name ?? "") : titleOf(branch);
		const text = cut(words);
		const length = text.length * LETTER;
		// Of a line that goes on it stands at its end, which is what one sees first.
		const label = merged
			? end - begin - BEND >= length ? {text, x: begin + BEND, end: false} : null
			: {text, x: nowX - 12, end: true};
		const span: [number, number] = [merged ? begin : Math.min(begin, nowX - 12 - length), end];
		let lane = taken.findIndex(spans => spans.every(([from, to]) => span[1] + 6 < from || span[0] - 6 > to));
		if (lane < 0) lane = taken.push([]) - 1;
		taken[lane].push(span);
		const y = MAIN_Y + LANE * (lane + 1);

		const [left, right] = [begin + (known || stretched ? BEND : 8), merged ? end - BEND : end - 10];
		const times = branch.commits.map(commit => time(commit.at));
		const [early, late] = [Math.min(...times), Math.max(...times)];
		const dots = times.map(at => {
			const place = stretched ? (late > early ? left + ((at - early) / (late - early)) * (right - left) : (left + right) / 2) : x(at);
			return Math.round(Math.min(Math.max(place, left), right));
		});

		const leave = begin > 0 ? `M${begin} ${MAIN_Y}C${begin + 16} ${MAIN_Y} ${begin + 8} ${y} ${begin + BEND} ${y}` : `M0 ${y}`;
		const last = Math.max(...dots);
		const path = merged
			? `${leave}H${end - BEND}C${end - 8} ${y} ${end - 16} ${MAIN_Y} ${end} ${MAIN_Y}`
			: `${leave}H${tone === "quiet" ? last : nowX}`;
		return {branch, tone, y, path, rest: tone === "quiet" ? `M${last} ${y}H${nowX}` : null, dots, label};
	});

	// Words of releases that would run into each other: the later one stays.
	let free = Infinity;
	const main = commits.map(({landedAt, tag}) => {
		const at = Math.round(x(time(landedAt)));
		const half = ((tag?.length ?? 0) * LETTER) / 2;
		const shown = tag !== null && at + half < free;
		if (shown) free = at - half - 6;
		return {x: at, tag, shown};
	});
	return {width: nowX + ASIDE, height: MAIN_Y + LANE * taken.length + 28, now: nowX, ticks, main, lines};
}

/** The state of a line in a few words. */
export function stateText(branch: Branch, now: number): string {
	const tone = toneOf(branch, now);
	if (tone === "working") return branch.agent ? t("{name} is working", {name: branch.agent.name}) : t("An agent is working");
	if (tone === "waiting") return t("Waits for you");
	if (tone === "merged") return t("Merged");
	if (tone === "quiet") return t("Quiet for {n} day|Quiet for {n} days", {n: quietDays(branch, now)});
	return t("Open##branch");
}
