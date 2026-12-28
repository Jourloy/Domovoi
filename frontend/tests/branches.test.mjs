import assert from "node:assert/strict";
import test from "node:test";
import {history, openBranches, stateText, titleOf, toneOf} from "../lib/branches.ts";

const NOW = new Date("2026-12-21T18:00:00").getTime();
const at = hours => new Date(NOW - hours * 3_600_000).toISOString();
const commit = (hours, changes) => ({sha: `${hours}`, at: at(hours), landedAt: at(hours), subject: "", tag: null, branch: null, ...changes});
const branch = (id, hours, changes) => ({id, name: id, issue: null, state: "open", agent: null, computer: null, from: null, mergedAt: null, ahead: 1, behind: 0, conflicts: null, total: 1, commits: hours.map(hour => commit(hour)), ...changes});
const merged = (id, hours, end) => branch(id, hours, {state: "merged", mergedAt: at(end)});
const brief = days => days.map(({day, entries}) => [day, ...entries.map(entry => entry.id)]);

test("what goes on comes first, forgotten branches after it, merged ones are not among them", () => {
	const list = [merged("m", [45], 40), branch("quiet", [190]), branch("late", [10]), branch("early", [20]), branch("wait", [25], {state: "waiting"}), branch("work", [50], {state: "working"})];
	assert.deepEqual(openBranches(list, NOW).map(({id}) => id), ["work", "wait", "late", "early", "quiet"]);
	assert.equal(toneOf(list[1], NOW), "quiet");
	assert.match(stateText(list[1], NOW), /^Quiet for 7.days$/);
	assert.equal(stateText(branch("a", [1], {state: "working", agent: {name: "Claude"}}), NOW), "Claude is working");
	assert.equal(titleOf(branch("dom-1", [1], {issue: {identifier: "DOM-1", title: "Rain"}})), "Rain");
});

test("the history goes by days, from new to old, an open branch is not in it", () => {
	const days = history({commits: [], branches: [merged("old", [60], 50), merged("first", [6], 5), merged("last", [3], 2), branch("open", [1])]});
	assert.deepEqual(brief(days), [["2026-12-21", "last", "first"], ["2026-12-19", "old"]]);
	assert.deepEqual(days.map(day => day.merged), [2, 1]);
});

test("commits made right in the main branch stand together at the end of their day, those a branch brought are only in it", () => {
	const commits = [commit(1), commit(2, {branch: "work"}), commit(4), commit(30), commit(31, {branch: "gone"})];
	const days = history({commits, branches: [merged("work", [3], 2)]});
	assert.deepEqual(brief(days), [["2026-12-21", "work", "2026-12-21"], ["2026-12-20", "2026-12-20"]]);
	assert.deepEqual(days.map(({entries}) => entries.at(-1).commits.map(({sha}) => sha)), [["1", "4"], ["30", "31"]]);
	assert.deepEqual(days.map(day => day.merged), [1, 0]);
});

test("a version stands over the work it came out with", () => {
	const [day] = history({commits: [commit(1), commit(2, {tag: "v2", branch: "work"})], branches: [merged("later", [2], 1), merged("work", [3], 2)]});
	assert.deepEqual(day.entries.map(({kind, id}) => `${kind} ${id}`), ["branch later", "release 2", "branch work", "direct 2026-12-21"]);
});
