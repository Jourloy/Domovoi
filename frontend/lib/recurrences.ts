import {perLanguage, t} from "./language";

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
	{get short() { return t("Mon"); }, get name() { return t("Monday"); }, get on() { return t("Mondays"); }},
	{get short() { return t("Tue"); }, get name() { return t("Tuesday"); }, get on() { return t("Tuesdays"); }},
	{get short() { return t("Wed"); }, get name() { return t("Wednesday"); }, get on() { return t("Wednesdays"); }},
	{get short() { return t("Thu"); }, get name() { return t("Thursday"); }, get on() { return t("Thursdays"); }},
	{get short() { return t("Fri"); }, get name() { return t("Friday"); }, get on() { return t("Fridays"); }},
	{get short() { return t("Sat"); }, get name() { return t("Saturday"); }, get on() { return t("Saturdays"); }},
	{get short() { return t("Sun"); }, get name() { return t("Sunday"); }, get on() { return t("Sundays"); }},
];

const list = perLanguage(locale => new Intl.ListFormat(locale));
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
	if (unit === "day") return every === 1 ? t("Every day") : t("Every {n} day|Every {n} days", {n: every});
	if (unit === "month") {
		const months = every === 1 ? t("Every month") : t("Every {n} month|Every {n} months", {n: every});
		const day = dayNumber(startsOn);
		// Only English writes the number with an ending: "the 15th". Other languages leave {ending} out.
		return t("{months} on the {day}{ending}", {months, day, ending: endings[ordinals.select(day)] ?? "th"});
	}
	const weeks = every === 1 ? t("Every week") : t("Every {n} week|Every {n} weeks", {n: every});
	const days = weekdays.join() === "1,2,3,4,5" ? t("weekdays") : list().format(weekdays.map(day => weekdayNames[day - 1].on));
	return t("{weeks} on {days}", {weeks, days});
}
