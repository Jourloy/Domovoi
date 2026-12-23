import {count} from "./format";

export type RepeatUnit = "day" | "week" | "month";
/** When a recurring issue comes: intervals are counted from `startsOn`, and months take its number. */
export type Schedule = {
	unit: RepeatUnit;
	every: number;
	/** Monday is 1; only weeks have them. */
	weekdays: number[];
	/** Empty while its field in the form has no date. */
	startsOn: string;
	/** A day begins by the clock of this zone. */
	timeZone: string;
};

/** Monday first, as the API counts them. */
export const weekdayNames = [
	{short: "Mon", name: "Monday", on: "Mondays"},
	{short: "Tue", name: "Tuesday", on: "Tuesdays"},
	{short: "Wed", name: "Wednesday", on: "Wednesdays"},
	{short: "Thu", name: "Thursday", on: "Thursdays"},
	{short: "Fri", name: "Friday", on: "Fridays"},
	{short: "Sat", name: "Saturday", on: "Saturdays"},
	{short: "Sun", name: "Sunday", on: "Sundays"},
];

const list = new Intl.ListFormat("en-US");
const ordinals = new Intl.PluralRules("en-US", {type: "ordinal"});
const endings: Partial<Record<Intl.LDMLPluralRule, string>> = {one: "st", two: "nd", few: "rd"};

const dayNumber = (day: string) => Number(day.slice(8));

/** A new schedule from this day, on its weekday. */
export function newSchedule(unit: RepeatUnit, day: string): Schedule {
	const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
	return {
		unit,
		every: 1,
		weekdays: unit === "week" ? [weekday] : [],
		startsOn: day,
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
	};
}

/** Some months have no such day: the issue comes on their last one. */
export const missesMonths = ({unit, startsOn}: Schedule) => unit === "month" && dayNumber(startsOn) > 28;

/** "Every week on Mondays", "Every 3 days", "Every month on the 15th". */
export function scheduleText({unit, every, weekdays, startsOn}: Schedule): string {
	if (unit === "day") return every === 1 ? "Every day" : `Every ${count(every, ["day", "days"])}`;
	if (unit === "month") {
		const months = every === 1 ? "Every month" : `Every ${count(every, ["month", "months"])}`;
		const day = dayNumber(startsOn);
		return `${months} on the ${day}${endings[ordinals.select(day)] ?? "th"}`;
	}
	const weeks = every === 1 ? "Every week" : `Every ${count(every, ["week", "weeks"])}`;
	const days = weekdays.join() === "1,2,3,4,5" ? "weekdays" : list.format(weekdays.map(day => weekdayNames[day - 1].on));
	return `${weeks} on ${days}`;
}
