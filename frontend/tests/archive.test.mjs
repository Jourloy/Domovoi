import assert from "node:assert/strict";
import test from "node:test";
import {archiveItems, days, deletionText} from "../lib/archive.ts";

const archive = {
	projects: [{id: "p", name: "Game", color: "gray", icon: "project", issueCount: 3, deletesAt: "2027-01-10T10:00:00Z"}],
	issues: [
		{id: "late", identifier: "DOM-2", kind: "model", title: "Late", project: null, deletesAt: "2027-01-12T10:00:00Z"},
		{id: "soon", identifier: "DOM-1", kind: "task", title: "Soon", project: "Game", deletesAt: "2027-01-02T10:00:00Z"},
	],
	analyses: [{id: "a", name: "Idea", deletesAt: "2027-01-11T10:00:00Z"}],
};

test("the archive is one list, what was archived last first", () => {
	const ids = only => archiveItems(archive, only).map(item => item.id);
	assert.deepEqual(ids("all"), ["late", "a", "p", "soon"]);
	assert.deepEqual(ids("issues"), ["late", "soon"]);
	assert.deepEqual(ids("projects"), ["p"]);
});

test("the day of deletion is named until it comes", () => {
	const now = Date.parse("2026-12-20T10:00:00Z");
	assert.match(deletionText("2027-01-10T10:00:00Z", now), /^Will be deleted Jan 10, 2027/);
	assert.equal(deletionText("2026-12-20T09:00:00Z", now), "Will be deleted soon");
	assert.equal(days(21), "21\u00a0days");
});
