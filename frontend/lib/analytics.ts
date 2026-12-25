import type {Platform, Publication, StatPoint, StatSource, Traffic, YoutubeDay} from "./api";
import {perLanguage} from "./language";
import {languageCodes as siteLanguages} from "./language/list";
import {shiftDay, type Metric} from "./stats";
import {platformNames} from "./videos";

export function steamLink(base: string, platform: Platform, id: string, profile: boolean) {
	const url = new URL(base);
	const appId = url.pathname.split("/")[2];
	url.search = new URLSearchParams({
		utm_source: platform,
		utm_medium: profile ? "profile" : "video",
		utm_campaign: "domovoi-" + appId,
		utm_content: id,
	}).toString();
	return url.toString();
}

export type Group = "platform" | "channel" | "post";
export function groupTraffic(rows: Traffic[], group: Group) {
	const result = new Map<
		string,
		{name: string; visits: number; tracked: number; wishlists: number; purchases: number}
	>();
	for (const item of rows) {
		const channel = item.channelId ? item.channel : platformNames[item.platform];
		const key =
			group === "post"
				? item.postId
				: group === "platform"
					? item.platform
					: (item.channelId ?? item.platform);
		if (!key) continue;
		const name =
			group === "post"
				? item.title + " · " + channel
				: group === "platform"
					? platformNames[item.platform]
					: channel;
		const totals = result.get(key) ?? {name, visits: 0, tracked: 0, wishlists: 0, purchases: 0};
		for (const metric of ["visits", "tracked", "wishlists", "purchases"] as const)
			totals[metric] += item[metric];
		result.set(key, totals);
	}
	return Array.from(result.values()).sort((a, b) => b.wishlists - a.wishlists);
}

/** Words that name a language in Steam and cannot be found in the names `Intl` gives. */
const words = new Map([
	["koreana", "ko"],
	["schinese", "zh"],
	["tchinese", "zh"],
	["brazilian", "pt"],
	["latam", "es"],
]);
/** The languages known by their names; a video can be translated into any of them. */
export const languageCodes = "en ru es pt de fr it zh ja ko pl tr uk cs nl sv da fi no hu ro bg el ar th vi id".split(" ");
for (const code of languageCodes) {
	words.set(code, code);
	for (const locale of [...siteLanguages, code]) {
		words.set(new Intl.DisplayNames([locale], {type: "language"}).of(code)!.toLowerCase(), code);
	}
}

/** The owner writes the language of a channel by hand ("английский", English, en), Steam has names of its own. */
export function languageKey(text: string): string {
	const name = text.trim().toLowerCase();
	return (
		words.get(name) ??
		name
			.split(/[^\p{L}]+/u)
			.map(word => words.get(word))
			.find(Boolean) ??
		name
	);
}

const names = perLanguage(locale => new Intl.DisplayNames([locale], {type: "language"}));
export function languageName(key: string): string {
	const name = words.get(key) === key ? names().of(key)! : key;
	return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Additions to wishlists by day; with a language, only of the players who use Steam in it. */
export function additions(source: StatSource, language: string): StatPoint[] {
	if (!language) return source.metrics.wishlist_adds ?? [];
	if (words.get(language) !== language) return [];
	const data = new Map<string, number>();
	for (const [metric, points] of Object.entries(source.metrics)) {
		if (!metric.startsWith("wishlist_language:") || languageKey(metric.split(":")[1]) !== language)
			continue;
		for (const [date, value] of points) data.set(date, (data.get(date) ?? 0) + value);
	}
	// A day with the whole breakdown and without this language had no additions in it.
	for (const [date] of source.metrics.wishlist_languages ?? []) if (!data.has(date)) data.set(date, 0);
	return Array.from(data.entries()).sort(([a], [b]) => a.localeCompare(b));
}

/**
 * Two equal periods: before the day of release and from it. While there are fewer full days after the release than
 * asked for, both periods are shorter, so they can still be compared. A cumulative metric is counted by its change.
 */
export function comparison(points: StatPoint[], day: string, days: number, kind: Metric["kind"]) {
	const values = new Map(points);
	const series = Array.from({length: days * 2}, (_, i) => {
		const date = shiftDay(day, i - days);
		const observed = values.get(date);
		const prev = values.get(shiftDay(date, -1));
		const value =
			kind === "total"
				? observed === undefined || prev === undefined
					? null
					: observed - prev
				: (observed ?? null);
		return {date, value};
	});
	let length = 0;
	while (
		length < days &&
		series[days + length].value !== null &&
		series[days - 1 - length].value !== null
	)
		length++;
	const period = (start: number) =>
		length
			? series.slice(start, start + length).reduce((sum, point) => sum + point.value!, 0) /
				(kind === "day" ? length : 1)
			: null;
	return {series, length, before: period(days - length), after: period(days)};
}

const pacific = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "America/Los_Angeles",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
});

/** The first days of a video on YouTube, its Pacific day of release included: `known` of them have data. */
export function firstDays(rows: YoutubeDay[] | null, publishedAt: string, days: number) {
	if (!rows?.length) return null;
	const start = pacific.format(new Date(publishedAt));
	const last = rows[rows.length - 1][0];
	const byDay = new Map(rows.map(row => [row[0], row]));
	const series: YoutubeDay[] = [];
	// YouTube gives no row for a day without views.
	for (let day = start; day <= last && series.length < days; day = shiftDay(day, 1)) {
		series.push(byDay.get(day) ?? [day, 0, 0, 0, 0, 0, 0]);
	}
	if (!series.length) return null;
	return {known: series.length, series, totals: [1, 2, 3, 4, 5, 6].map(i => sumOf(series, i))};
}
export const sumOf = (rows: YoutubeDay[], column: number) =>
	rows.reduce((sum, row) => sum + Number(row[column]), 0);

/** One column of the YouTube days of all these publications together, by day. */
export function youtubeDays(posts: Publication[], column: number): StatPoint[] {
	const result = new Map<string, number>();
	for (const row of posts.flatMap(post => post.metrics ?? []))
		result.set(row[0], (result.get(row[0]) ?? 0) + Number(row[column]));
	return Array.from(result.entries()).sort(([a], [b]) => a.localeCompare(b));
}

/** A video with its publications; the day is that of the first one, UTC. */
export type Release = {identifier: string; name: string; day: string; posts: Released[]};
export type Released = Publication & {publishedAt: string};

/** Publications by video, the newest first. With a language, only the publications in it. */
export function releases(posts: Publication[], language: string): Release[] {
	const result = new Map<string, Release>();
	for (const post of posts) {
		if (!isReleased(post) || (language && languageKey(post.language ?? "") !== language)) continue;
		const day = post.publishedAt.slice(0, 10);
		const release = result.get(post.identifier) ?? {
			identifier: post.identifier,
			name: post.name,
			day,
			posts: [],
		};
		if (day < release.day) release.day = day;
		release.posts.push(post);
		result.set(post.identifier, release);
	}
	return Array.from(result.values()).sort((a, b) => b.day.localeCompare(a.day));
}
const isReleased = (post: Publication): post is Released => post.publishedAt !== null;

/** Publications of one video by language; those without a language are told apart by platform and go last. */
export function byLanguage(posts: Released[]) {
	const result = new Map<
		string,
		{key: string; language: string; name: string; day: string; posts: Released[]}
	>();
	for (const post of posts) {
		const language = languageKey(post.language ?? "");
		const key = language || post.platform;
		const day = post.publishedAt.slice(0, 10);
		const name = language ? languageName(language) : platformNames[post.platform];
		const group = result.get(key) ?? {key, language, name, day, posts: []};
		if (day < group.day) group.day = day;
		group.posts.push(post);
		result.set(key, group);
	}
	return Array.from(result.values()).sort((a, b) => Number(!a.language) - Number(!b.language));
}

/** Whether Steam tells the additions of players who use it in this language. */
export const isSplit = (source: StatSource, language: string) =>
	words.get(language) === language &&
	Object.keys(source.metrics).some(metric => metric.startsWith("wishlist_language:"));

/** Whose additions a video is compared by: of its only language, or of all players. */
export function steamLanguage(
	source: StatSource,
	release: Pick<Release, "posts">,
	chosen: string
): string {
	const groups = byLanguage(release.posts);
	const language = chosen || (groups.length === 1 ? groups[0].language : "");
	return isSplit(source, language) ? language : "";
}

/** The first days of several publications together; `known` is of the one with the least data. */
export function firstDaysOf(posts: Released[], days: number) {
	const found = posts.flatMap(post => firstDays(post.metrics, post.publishedAt, days) ?? []);
	if (!found.length) return null;
	return {
		known: Math.min(...found.map(item => item.known)),
		totals: found[0].totals.map((_, i) => found.reduce((sum, item) => sum + item.totals[i], 0)),
	};
}
