import type {EndedRun, RunDay} from "./api";
import {today} from "./format";

/** The calendar and the timeline of agent runs: what to draw, apart from how. */

export type ActivityMetric = "runs" | "tokens";

const WEEKS = 26;
const DAY_MS = 86_400_000;

/** Monday half a year back: where the calendar begins. */
export function calendarStart(now: Date): Date {
	const sinceMonday = (now.getDay() + 6) % 7;
	return new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday - (WEEKS - 1) * 7);
}

/** Every day from the start of the calendar to today; the API leaves out those without runs. */
export function calendarDays(days: RunDay[], now: Date): RunDay[] {
	const known = new Map(days.map(item => [item.day, item]));
	const start = calendarStart(now);
	const all: RunDay[] = [];
	for (let i = 0; ; i++) {
		const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
		if (date > now) return all;
		const day = today(date);
		all.push(known.get(day) ?? {day, runs: 0, tokens: 0});
	}
}

/** How dark a day is: 0 for none, then quarters of the busiest day. */
export function level(value: number, max: number): number {
	return value > 0 ? Math.ceil((value / max) * 4) : 0;
}

export type Span = {from: Date; to: Date};

/** A day of the calendar, or the last 24 hours. A day of a clock change is an hour shorter or longer. */
export function spanOf(day: string | null, now: Date): Span {
	if (!day) return {from: new Date(now.getTime() - DAY_MS), to: now};
	const [y, m, d] = day.split("-").map(Number);
	return {from: new Date(y, m - 1, d), to: new Date(y, m - 1, d + 1)};
}

/** The day before or after. */
export function shiftDay(day: string, by: number): string {
	const [y, m, d] = day.split("-").map(Number);
	return today(new Date(y, m - 1, d + by));
}

/** Every third hour of the clock within the span, with its place in percent. */
export function hourTicks({from, to}: Span): {label: string; at: number}[] {
	const ticks = [];
	const tick = new Date(from.getFullYear(), from.getMonth(), from.getDate());
	for (; tick <= to; tick.setHours(tick.getHours() + 3)) {
		if (tick < from) continue;
		ticks.push({
			label: `${String(tick.getHours()).padStart(2, "0")}:00`,
			at: ((tick.getTime() - from.getTime()) / (to.getTime() - from.getTime())) * 100,
		});
	}
	return ticks;
}

/** One run, or short ones close to each other that ended alike. */
export type Bar = {runs: EndedRun[]; lane: number; left: number; width: number};
export type AgentRow = {id: string; name: string; lanes: number; bars: Bar[]};

/** The narrowest bar, in percent: a run of seconds still has to be seen. */
const MIN_WIDTH = 0.6;
/** A bar of several short runs: their number has to fit. */
const GROUP_WIDTH = 2.6;

/**
 * A row per agent; runs that went on at once stand under each other. Short runs close together are one bar:
 * drawn apart they would take a lane each, though they did not go on at once. Runs come in the order they started.
 */
export function agentRows(runs: EndedRun[], {from, to}: Span): AgentRow[] {
	const agents = new Map<string, {name: string; long: Bar[]; short: Bar[]}>();
	const place = (iso: string) => {
		const share = (new Date(iso).getTime() - from.getTime()) / (to.getTime() - from.getTime());
		return Math.min(Math.max(share, 0), 1) * 100;
	};
	for (const run of runs) {
		const agent = agents.get(run.agentId) ?? {name: run.agent, long: [], short: []};
		agents.set(run.agentId, agent);
		const left = place(run.startedAt);
		const width = place(run.endedAt) - left;
		const bar = {runs: [run], lane: 0, left, width};
		if (width >= MIN_WIDTH) {
			agent.long.push(bar);
			continue;
		}
		const group = agent.short.findLast(({runs: [first]}) => first.ok === run.ok);
		if (group && left < group.left + GROUP_WIDTH) group.runs.push(run);
		else agent.short.push(bar);
	}
	return [...agents]
		.map(([id, {name, long, short}]) => {
			for (const bar of short) {
				bar.width = bar.runs.length > 1 ? GROUP_WIDTH : MIN_WIDTH;
				bar.left = Math.min(bar.left, 100 - bar.width);
			}
			const ends: number[] = [];
			const bars = [...long, ...short].sort((a, b) => a.left - b.left);
			for (const bar of bars) {
				const free = ends.findIndex(end => end <= bar.left);
				bar.lane = free < 0 ? ends.length : free;
				ends[bar.lane] = bar.left + bar.width;
			}
			return {id, name, lanes: ends.length, bars};
		})
		.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** The page of what a run was about; none when the issue is gone. */
export function runHref(slug: string, run: Pick<EndedRun, "issue" | "kind" | "title">): string | null {
	if (run.kind === "analysis") return `/w/${slug}/analysis/${run.issue}`;
	return run.title === null ? null : `/w/${slug}/issue/${run.issue.split("#")[0]}`;
}
