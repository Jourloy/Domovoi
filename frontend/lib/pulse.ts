import type {PulsePoint} from "./api";
import {t} from "./language";
import type {Span} from "./run-activity";

/** The load of a computer over the last day: what to draw, apart from how. */

export type PulseMetric = "cpu" | "gpu" | "memory";
export const pulseMetrics: {id: PulseMetric; name: string}[] = [
	{id: "cpu", get name() { return t("Processor"); }},
	{id: "gpu", get name() { return t("Graphics card"); }},
	{id: "memory", get name() { return t("Memory"); }},
];

const MINUTE = 60_000;
/** A point of the chart is the average of so many minutes. */
const STEP = 5 * MINUTE;
const STEPS = 288;

export type PulseStep = {from: number} & Record<PulseMetric, number | null>;

const average = (values: (number | null)[]) => {
	const known = values.filter(value => value !== null);
	return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};

/** Five minutes at a time; `null` where the app was not running. */
export function pulseSteps(points: PulsePoint[], {from}: Span): PulseStep[] {
	const groups: PulsePoint[][] = Array.from({length: STEPS}, () => []);
	for (const point of points) {
		groups[Math.floor((Date.parse(point.at) - from.getTime()) / STEP)]?.push(point);
	}
	return groups.map((group, index) => ({
		from: from.getTime() + index * STEP,
		cpu: average(group.map(point => point.cpu)),
		gpu: average(group.map(point => point.gpu)),
		memory: average(group.map(point => point.memory)),
	}));
}

/** The outline and the filled shape of a metric in a box STEPS wide and 100 high, apart for each stretch without gaps. */
export function pulsePaths(steps: PulseStep[], metric: PulseMetric): {line: string; area: string} {
	const stretches: {x: number; y: number}[][] = [[]];
	steps.forEach((step, index) => {
		const value = step[metric];
		if (value === null) {
			if (stretches[stretches.length - 1].length) stretches.push([]);
			return;
		}
		// A step is drawn as wide as it is: one alone is still seen.
		stretches[stretches.length - 1].push({x: index, y: 100 - value}, {x: index + 1, y: 100 - value});
	});
	const drawn = stretches.filter(stretch => stretch.length);
	const outline = (stretch: {x: number; y: number}[]) =>
		stretch.map(({x, y}) => `${x} ${Math.round(y * 10) / 10}`).join("L");
	return {
		line: drawn.map(stretch => `M${outline(stretch)}`).join(""),
		area: drawn
			.map(stretch => `M${stretch[0].x} 100L${outline(stretch)}L${stretch[stretch.length - 1].x} 100Z`)
			.join(""),
	};
}

export type ProgramBar = {job: string; from: number; to: number; left: number; width: number; lane: number};
export type ProgramRow = {program: string; lanes: number; bars: ProgramBar[]};

/** The narrowest bar, in percent. */
const MIN_WIDTH = 0.6;

/** A row a program, a bar for each time a run had it open: minutes one after another, a lost one or two do not break it. */
export function programRows(points: PulsePoint[], {from, to}: Span): ProgramRow[] {
	const rows = new Map<string, {job: string; from: number; to: number}[]>();
	for (const point of points) {
		const at = Date.parse(point.at);
		for (const {job, program} of point.programs) {
			const bars = rows.get(program) ?? [];
			rows.set(program, bars);
			const open = bars.find(bar => bar.job === job && at - bar.to <= 2 * MINUTE);
			if (open) open.to = at + MINUTE;
			else bars.push({job, from: at, to: at + MINUTE});
		}
	}
	const whole = to.getTime() - from.getTime();
	const place = (at: number) => Math.min(Math.max((at - from.getTime()) / whole, 0), 1) * 100;
	return [...rows]
		.map(([program, bars]) => {
			const ends: number[] = [];
			const placed = bars.map(bar => {
				const left = Math.min(place(bar.from), 100 - MIN_WIDTH);
				const width = Math.max(place(bar.to) - left, MIN_WIDTH);
				const free = ends.findIndex(end => end <= left);
				const lane = free < 0 ? ends.length : free;
				ends[lane] = left + width;
				return {...bar, left, width, lane};
			});
			return {program, lanes: ends.length, bars: placed};
		})
		.sort((a, b) => a.program.localeCompare(b.program, "en"));
}

export type PulseHour = {from: number; programs: string[]} & Record<PulseMetric, {average: number; peak: number} | null>;

/** The same by hours, for the table: the latest first, without those the app was not running in. */
export function pulseHours(points: PulsePoint[]): PulseHour[] {
	const hours = new Map<number, PulsePoint[]>();
	for (const point of points) {
		const hour = new Date(point.at).setMinutes(0, 0, 0);
		hours.set(hour, [...(hours.get(hour) ?? []), point]);
	}
	const sum = (values: (number | null)[]) => {
		const mean = average(values);
		return mean === null ? null : {average: mean, peak: Math.max(...values.map(value => value ?? 0))};
	};
	return [...hours]
		.sort(([a], [b]) => b - a)
		.map(([from, group]) => ({
			from,
			cpu: sum(group.map(point => point.cpu)),
			gpu: sum(group.map(point => point.gpu)),
			memory: sum(group.map(point => point.memory)),
			programs: [...new Set(group.flatMap(point => point.programs.map(item => item.program)))],
		}));
}
