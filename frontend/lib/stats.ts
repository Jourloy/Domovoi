/* Statistics of games: what the numbers of the API mean and how they read. */
import type {GamePlatform, StatPlatform, StatPoint} from "./api";
import {formatDay} from "./format";

export type Metric = {
	id: string;
	name: string;
	/** `total` grows from day to day, `sum` adds the days up, `day` is about one day. */
	kind: "total" | "sum" | "day";
	unit?: "usd" | "robux" | "percent" | "minutes";
};

/** In the order of use: what the developer's key opens goes first on Steam, where most games are not out yet. */
export const platformMetrics: Record<StatPlatform, Metric[]> = {
	steam: [
		{id: "wishlists", name: "On wishlists", kind: "total"},
		{id: "wishlist_adds", name: "Wishlist additions", kind: "sum"},
		{id: "wishlist_deletes", name: "Wishlist removals", kind: "sum"},
		{id: "units", name: "Copies sold", kind: "sum"},
		{id: "revenue", name: "Revenue", kind: "sum", unit: "usd"},
		{id: "followers", name: "Followers", kind: "total"},
		{id: "players", name: "Peak players", kind: "day"},
		{id: "reviews", name: "Reviews", kind: "total"},
		{id: "rating", name: "Positive reviews", kind: "day", unit: "percent"},
	],
	roblox: [
		{id: "players", name: "Peak players", kind: "day"},
		{id: "dau", name: "Daily players", kind: "day"},
		{id: "visits", name: "Visits", kind: "total"},
		{id: "revenue", name: "Revenue", kind: "sum", unit: "robux"},
		{id: "retention_d1", name: "Day 1 retention", kind: "day", unit: "percent"},
		{id: "retention_d7", name: "Day 7 retention", kind: "day", unit: "percent"},
		{id: "session", name: "Average session", kind: "day", unit: "minutes"},
		{id: "favorites", name: "Favorites", kind: "total"},
		{id: "rating", name: "Positive ratings", kind: "day", unit: "percent"},
	],
};

export const collects = (platform: GamePlatform): platform is StatPlatform => platform in platformMetrics;

const whole = new Intl.NumberFormat("en-US", {maximumFractionDigits: 0});
const tenths = new Intl.NumberFormat("en-US", {maximumFractionDigits: 1});
const compact = new Intl.NumberFormat("en-US", {notation: "compact", maximumFractionDigits: 1});

export function formatValue({unit}: Metric, value: number): string {
	switch (unit) {
		case "usd":
			return `$${whole.format(value)}`;
		case "robux":
			return `R$${whole.format(value)}`;
		case "percent":
			return `${tenths.format(value)}%`;
		case "minutes":
			return `${tenths.format(value)}\u00a0min`;
		default:
			return whole.format(value);
	}
}

/** For the axis: "1.2M". */
export const formatTick = (value: number) => compact.format(value);

/** The day that many days later (or earlier). */
export function shiftDay(day: string, days: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

/** The number of a metric and what it is about; the days are those of the API, UTC. */
export function summary(metric: Metric, points: StatPoint[], today: string): {value: string; note: string} {
	const [lastDay, last] = points[points.length - 1];
	if (metric.kind === "day") return {value: formatValue(metric, last), note: formatDay(lastDay)};
	const monthAgo = shiftDay(today, -30);
	if (metric.kind === "sum") {
		const sum = points.reduce((total, [day, value]) => (day >= monthAgo ? total + value : total), 0);
		return {value: formatValue(metric, sum), note: "in 30 days"};
	}
	const from = points.findLast(([day]) => day <= monthAgo) ?? points[0];
	const change = last - from[1];
	const period = from[0] <= monthAgo ? "in 30 days" : `since ${formatDay(from[0])}`;
	return {
		value: formatValue(metric, last),
		note:
			from[0] === lastDay
				? formatDay(lastDay)
				: change
					? `${change > 0 ? "+" : "−"}${formatValue(metric, Math.abs(change))} ${period}`
					: `No change ${period}`,
	};
}

/** Every day from the first one, so gaps in the data are seen: a day without sales is zero, a day without a measurement is nothing. */
export function everyDay(metric: Metric, points: StatPoint[], today: string): {day: string; value: number | null}[] {
	const values = new Map(points);
	const lastDay = points[points.length - 1][0];
	const end = metric.kind === "sum" && lastDay < today ? shiftDay(today, -1) : lastDay;
	const days = [];
	for (let day = points[0][0]; day <= end; day = shiftDay(day, 1)) {
		days.push({day, value: values.get(day) ?? (metric.kind === "sum" ? 0 : null)});
	}
	return days;
}
