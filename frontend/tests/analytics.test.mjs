import test from "node:test";
import assert from "node:assert/strict";
import {
	additions,
	byLanguage,
	comparison,
	firstDays,
	groupTraffic,
	languageKey,
	languageName,
	releases,
	steamLink,
	youtubeDays,
} from "../lib/analytics.ts";

test("the two periods are equal, and missing game data is not zero", () => {
	const points = [
		["2026-03-01", 0],
		["2026-03-02", 9],
		["2026-03-03", 5],
	];
	const pick = ({length, before, after}) => [length, before, after];
	assert.deepEqual(pick(comparison(points, "2026-03-02", 1, "sum")), [1, 0, 9]);
	assert.deepEqual(pick(comparison(points.slice(1), "2026-03-02", 1, "sum")), [0, null, null]);
	assert.deepEqual(pick(comparison(points, "2026-03-03", 1, "total")), [1, 9, -4]);
	assert.deepEqual(pick(comparison(points, "2026-03-02", 1, "total")), [0, null, null]);
});

test("a fresh release compares as many days as it has", () => {
	const points = [1, 2, 3, 4, 50, 60].map((n, i) => ["2026-04-0" + (i + 1), n]);
	const result = comparison(points, "2026-04-05", 3, "sum");
	assert.deepEqual([result.length, result.before, result.after], [2, 7, 110]);
	assert.equal(result.series.length, 6);
	assert.equal(result.series[5].value, null);
});

test("YouTube uses Pacific reporting days and tells how many of them are known", () => {
	const metrics = [
		["2026-03-01", 19, 2, 1, 0, 4, 0],
		["2026-03-03", 17, 1, 0, 1, 5, 1],
	];
	assert.equal(firstDays(metrics, "2026-03-02T03:00:00Z", 1).totals[0], 19);
	const week = firstDays(metrics, "2026-03-02T03:00:00Z", 7);
	assert.deepEqual([week.known, week.totals[0]], [3, 36]);
	assert.equal(firstDays(metrics, "2026-03-09T12:00:00Z", 7), null);
	assert.equal(firstDays(null, "2026-03-09T12:00:00Z", 7), null);
});

test("YouTube days of several publications add up by day", () => {
	const posts = [
		{metrics: [["2026-03-03", 5, 0, 0, 0, 0, 1], ["2026-03-04", 7, 0, 0, 0, 0, 0]]},
		{metrics: [["2026-03-02", 1, 0, 0, 0, 0, 0], ["2026-03-03", 10, 0, 0, 0, 0, 2]]},
		{metrics: null},
	];
	assert.deepEqual(youtubeDays(posts, 1), [["2026-03-02", 1], ["2026-03-03", 15], ["2026-03-04", 7]]);
	assert.deepEqual(youtubeDays(posts, 6).map(([, value]) => value), [0, 3, 0]);
});

test("a language is recognized however the owner and Steam write it", () => {
	for (const text of ["Английский", "английский язык", "English", "en", "en-US"])
		assert.equal(languageKey(text), "en");
	assert.equal(languageKey("Simplified Chinese"), "zh");
	assert.equal(languageKey("schinese"), "zh");
	assert.equal(languageKey("Portuguese - Brazil"), "pt");
	assert.equal(languageKey("Latam Spanish"), "es");
	assert.equal(languageKey(" Эльфийский "), "эльфийский");
	assert.equal(languageName("en"), "English");
	assert.equal(languageName("эльфийский"), "Эльфийский");
});

test("publications of one day are told apart by video and language", () => {
	const post = (identifier, language, publishedAt, platform = "youtube") => ({
		identifier,
		name: identifier,
		language,
		publishedAt,
		platform,
	});
	const posts = [
		post("A-1", "English", "2026-05-02T10:00:00Z"),
		post("A-1", "русский", "2026-05-01T10:00:00Z"),
		post("A-1", null, "2026-05-01T10:00:00Z", "tiktok"),
		post("A-2", "ru", "2026-05-03T10:00:00Z"),
		post("A-3", "ru", null),
	];
	const all = releases(posts, "");
	assert.deepEqual(
		all.map(item => [item.identifier, item.day]),
		[
			["A-2", "2026-05-03"],
			["A-1", "2026-05-01"],
		]
	);
	assert.deepEqual(
		byLanguage(all[1].posts).map(item => item.name),
		["English", "Russian", "TikTok"]
	);
	assert.deepEqual(
		releases(posts, "en").map(item => [item.identifier, item.day, item.posts.length]),
		[["A-1", "2026-05-02", 1]]
	);
});

test("each post has a stable link and profile conversions stay separate", () => {
	const url = new URL(steamLink("https://store.steampowered.com/app/7", "youtube", "post-one", false));
	assert.equal(url.searchParams.get("utm_content"), "post-one");
	assert.equal(url.searchParams.get("utm_medium"), "video");
	const rows = [
		{
			platform: "youtube",
			channelId: "a",
			channel: "A",
			postId: "1",
			visits: 20,
			tracked: 12,
			wishlists: 2,
			purchases: 0,
		},
		{
			platform: "youtube",
			channelId: "b",
			channel: "B",
			postId: null,
			visits: 40,
			tracked: 22,
			wishlists: 3,
			purchases: 1,
		},
	];
	assert.equal(groupTraffic(rows, "platform")[0].wishlists, 5);
	assert.equal(groupTraffic(rows, "channel").length, 2);
	assert.equal(groupTraffic(rows, "post")[0].wishlists, 2);
	assert.equal(groupTraffic(rows, "post").length, 1);
});

test("language data fills zero only for dates with a complete Steam breakdown", () => {
	const source = {
		metrics: {
			wishlist_adds: [
				["2026-03-01", 5],
				["2026-03-02", 2],
				["2026-03-03", 3],
			],
			"wishlist_language:Spanish": [["2026-03-01", 3]],
			"wishlist_language:Latam Spanish": [["2026-03-01", 1]],
			wishlist_languages: [
				["2026-03-01", 1],
				["2026-03-02", 1],
			],
		},
	};
	assert.deepEqual(additions(source, "es"), [
		["2026-03-01", 4],
		["2026-03-02", 0],
	]);
	assert.deepEqual(additions(source, "эльфийский"), []);
	assert.deepEqual(additions(source, ""), source.metrics.wishlist_adds);
});

test("averages use equal windows", () => {
	const points = [3, 0, 9, 80, 4, 6].map((n, i) => ["2026-04-0" + (i + 1), n]);
	const result = comparison(points, "2026-04-04", 3, "day");
	assert.deepEqual([result.before, result.after], [4, 30]);
});
