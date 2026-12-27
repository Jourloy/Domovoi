import assert from "node:assert/strict";
import test from "node:test";
import {changedFiles, formatDuration, perIssue, periodStart, runKindNames, successShare} from "../lib/runs.ts";

test("a period starts at local midnight today, 7 or 30 days back, or never", () => {
	const now = new Date(2026, 11, 16, 15, 30);
	assert.equal(periodStart("today", now), new Date(2026, 11, 16).toISOString());
	assert.equal(periodStart("week", now), new Date(now.getTime() - 7 * 86_400_000).toISOString());
	assert.equal(periodStart("month", now), new Date(now.getTime() - 30 * 86_400_000).toISOString());
	assert.equal(periodStart("all", now), null);
});

test("a run lasts seconds, minutes or hours, and the share of good ones is whole percent", () => {
	assert.equal(formatDuration(200), "1\u00a0s");
	assert.equal(formatDuration(40_000), "40\u00a0s");
	assert.equal(formatDuration(12 * 60_000), "12\u00a0min");
	assert.equal(formatDuration(65 * 60_000), "1\u00a0h 05\u00a0min");
	assert.equal(successShare({runs: 3, succeeded: 2}), "67%");
	assert.equal(successShare({runs: 0, succeeded: 0}), "—");
});

test("an issue costs all of its runs", () => {
	assert.deepEqual(perIssue({runs: 3, issues: 2, tokens: 300, avgMs: 60_000}), {tokens: 150, ms: 90_000});
});

test("every kind of run the API takes has a name", () => {
	const kinds = ["check", "work", "groom", "comment", "council", "summary", "video", "article", "deal", "model", "build", "evaluation", "analysis", "measure"];
	assert.deepEqual(Object.keys(runKindNames).sort(), kinds.sort());
});

test("files of a run are counted once, with the lines of all its commits and those left out", () => {
	const commit = {repo: "farm", sha: "a", subject: "", url: null};
	const file = (path, added, deleted) => ({path, added, deleted});
	const changed = changedFiles([
		{...commit, fileCount: 2, added: 3, deleted: 1, files: [file("pig.ts", 3, 1), file("pig.png", null, null)]},
		{...commit, fileCount: 5, added: 9, deleted: 0, files: [file("pig.ts", 2, 0)]},
		{...commit, repo: "site", fileCount: 1, added: 1, deleted: 0, files: [file("pig.ts", 1, 0)]},
	]);
	assert.deepEqual(changed.files, [
		{repo: "farm", path: "pig.ts", added: 5, deleted: 1},
		{repo: "farm", path: "pig.png", added: null, deleted: null},
		{repo: "site", path: "pig.ts", added: 1, deleted: 0},
	]);
	assert.deepEqual([changed.hidden, changed.added, changed.deleted], [4, 13, 1]);
});
