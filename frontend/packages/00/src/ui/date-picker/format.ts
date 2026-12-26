/*
 * No "use client" here on purpose: pure functions over `Date` and `Intl`, callable from Server Components and from the
 * picker components alike. Dates are local calendar days: a `Date` carries its day in the fields of the local zone.
 */
import type {DateRange} from "react-day-picker";
import {intlLocale} from "../../locale";

/** Only the locale code is read, so `ru` from `react-day-picker/locale` or `date-fns/locale` both fit. */
export type DatePickerLocale = {code?: string} | undefined;

function code(locale: DatePickerLocale) {
	return locale?.code ?? intlLocale();
}

/** Russian dates in `Intl` end with the era mark « г.» («12 октября 2026 г.»); in a field it is noise, so it is cut. */
function stripEra(text: string, localeCode: string) {
	return localeCode.startsWith("ru") ? text.replace(/[\s ]г\./g, "") : text;
}

/** «12 октября 2026» — the day, the month in full, the year. The shadcn recipe's «PPP», in the picker's locale. */
export function formatPickerDate(date: Date, locale?: DatePickerLocale) {
	const localeCode = code(locale);
	const text = new Intl.DateTimeFormat(localeCode, {
		day: "numeric",
		month: "long",
		year: "numeric",
	}).format(date);
	return stripEra(text, localeCode);
}

/** «12.10.2026» — the numeric form people type; the field of `DatePickerInput` shows it by default. */
export function formatPickerNumericDate(date: Date, locale?: DatePickerLocale) {
	return new Intl.DateTimeFormat(code(locale), {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	}).format(date);
}

/**
 * «12–18 окт. 2026»: a range in one month shares the month and the year, a range across months or years keeps what
 * differs («28 сент. – 4 окт. 2026»). A range with only a start is just the start date («12 окт. 2026»).
 */
export function formatPickerRange(range: DateRange | undefined, locale?: DatePickerLocale) {
	if (!range?.from) return "";
	const localeCode = code(locale);
	const format = new Intl.DateTimeFormat(localeCode, {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
	const text = range.to ? format.formatRange(range.from, range.to) : format.format(range.from);
	return stripEra(text, localeCode);
}

/** `2026-10-12` — the value a hidden form field carries (the local day, never shifted by the time zone). */
export function toIsoDate(date: Date) {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${String(date.getFullYear()).padStart(4, "0")}-${month}-${day}`;
}

/** Month names as people write them: full («октябрь», «октября»), short («окт», «сент», «нояб») or with a dot. */
const monthPatterns: RegExp[] = [
	/^янв(?:ар[ья])?$/,
	/^фев(?:р(?:аль|аля)?)?$/,
	/^мар(?:та?)?$/,
	/^апр(?:ел[ья])?$/,
	/^ма[йя]$/,
	/^июн[ья]?$/,
	/^июл[ья]?$/,
	/^авг(?:уста?)?$/,
	/^сен(?:т(?:ябр[ья])?)?$/,
	/^окт(?:ябр[ья])?$/,
	/^ноя(?:б(?:р[ья])?)?$/,
	/^дек(?:абр[ья])?$/,
];

function monthFromName(name: string) {
	const lower = name.toLowerCase().replace(/\.$/, "");
	const index = monthPatterns.findIndex(pattern => pattern.test(lower));
	return index === -1 ? undefined : index;
}

function build(year: number, month: number, day: number) {
	if (year < 1000 || year > 9999 || month < 0 || month > 11 || day < 1 || day > 31) return undefined;
	const date = new Date(year, month, day);
	// Date rolls 31 February over to March: a day that did not stay itself was not a day.
	if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day)
		return undefined;
	return date;
}

function fullYear(text: string, allowShortYear: boolean) {
	if (text.length === 4) return Number(text);
	if (text.length === 2 && allowShortYear) {
		const short = Number(text);
		return short <= 69 ? 2000 + short : 1900 + short;
	}
	return undefined;
}

/**
 * Reads a typed date: `12.10.2026`, `12/10/2026`, `12-10-2026`, `12 10 2026`, `2026-10-12`, `2026/10/12` and, for Russian, `12 октября 2026`
 * (the month by name or abbreviation, the « г.» optional). Day first, as people write dates in Russian. Returns
 * `undefined` for text that is not a real calendar day.
 *
 * A two-digit year (`12.10.26`) is accepted only with `allowShortYear`: while the user is still typing `12.10.20`
 * the field must not decide that the year is 2020.
 */
export function parsePickerDate(text: string, options: {allowShortYear?: boolean} = {}) {
	const value = text.trim();
	if (!value) return undefined;
	const allowShortYear = options.allowShortYear ?? false;

	const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
	if (iso) return build(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

	const numeric = /^(\d{1,2})[./,\-\s]+(\d{1,2})[./,\-\s]+(\d{2}|\d{4})$/.exec(value);
	if (numeric) {
		const year = fullYear(numeric[3] ?? "", allowShortYear);
		return year === undefined ? undefined : build(year, Number(numeric[2]) - 1, Number(numeric[1]));
	}

	const named = /^(\d{1,2})\s+([а-яё]+\.?)\s+(\d{2}|\d{4})(?:\s*г(?:ода|\.)?)?$/i.exec(value);
	if (named) {
		const month = monthFromName(named[2] ?? "");
		const year = fullYear(named[3] ?? "", allowShortYear);
		return month === undefined || year === undefined
			? undefined
			: build(year, month, Number(named[1]));
	}
	return undefined;
}
