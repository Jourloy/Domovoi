import assert from "node:assert/strict";
import test from "node:test";
import {MAIN_Y, branchMap, branchOrder, stateText, toneOf} from "../lib/branches.ts";

const NOW = new Date("2026-12-21T18:00:00").getTime();
const at = hours => new Date(NOW - hours * 3_600_000).toISOString();
const commit = hours => ({sha: `${hours}`, at: at(hours), landedAt: at(hours), subject: "", tag: null, branch: null});
const branch = (id, hours, changes) => ({id, name: id, issue: null, state: "open", agent: null, computer: null, from: at(hours[0]), mergedAt: null, ahead: 1, behind: 0, conflicts: null, total: 1, commits: hours.slice(1).reverse().map(commit), ...changes});
const merged = (id, hours, end) => branch(id, hours, {state: "merged", mergedAt: at(end)});

test("what goes on comes first, forgotten branches after it, merged ones last", () => {
	const list = [merged("m1", [50, 45], 40), merged("m2", [30, 25], 20), branch("quiet", [200, 190]), branch("open", [20, 10]), branch("wait", [30, 25], {state: "waiting"}), branch("work", [60, 50], {state: "working"})];
	assert.deepEqual(branchOrder(list, NOW).map(({id}) => id), ["work", "wait", "open", "quiet", "m2", "m1"]);
	assert.equal(toneOf(list[2], NOW), "quiet");
	assert.match(stateText(list[2], NOW), /^Quiet for 7.days$/);
	assert.equal(stateText(branch("a", [2, 1], {state: "working", agent: {name: "Claude"}}), NOW), "Claude is working");
});

test("lines that meet in time have lanes of their own, others share one", () => {
	const lane = (lines, id) => (lines.find(line => line.branch.id === id).y - MAIN_Y) / 46;
	const {lines, height} = branchMap({commits: [commit(1)], branches: [merged("a", [160, 150], 130), merged("b", [150, 140], 100), merged("c", [60, 50], 40)]}, "week", NOW);
	assert.deepEqual(["c", "b", "a"].map(id => lane(lines, id)), [1, 1, 2]);
	assert.ok(height > lines.find(line => line.branch.id === "a").y);
});

test("a short piece of work is still a line, and ends when it was merged", () => {
	const {lines: [line], now} = branchMap({commits: [commit(1)], branches: [merged("DOM-1", [26, 25.5, 25], 24)]}, "week", NOW);
	assert.match(line.path, new RegExp(`${now - 96} ${MAIN_Y}$`));
	assert.equal(line.dots.length, 2);
	assert.ok(line.dots[1] < line.dots[0], "from new to old");
	assert.deepEqual([line.label.text, line.label.end], ["DOM-1", false]);
	assert.equal(branchMap({commits: [commit(1)], branches: [merged("a-very-long-name-of-a-branch", [26, 25], 24)]}, "week", NOW).lines[0].label, null);
});

test("a forgotten branch is broken off after its last commit, one from before the map comes from its edge", () => {
	const {lines: [line], now} = branchMap({commits: [commit(1)], branches: [branch("old", [5000, 160, 150])]}, "week", NOW);
	assert.match(line.path, /^M0 /);
	assert.equal(line.rest, `M${Math.max(...line.dots)} ${line.y}H${now}`);
});

test("words of releases do not run into each other", () => {
	const tagged = (hours, tag) => ({...commit(hours), tag});
	const {main} = branchMap({commits: [tagged(1, "v3"), tagged(2, "v2"), tagged(40, "v1")], branches: []}, "week", NOW);
	assert.deepEqual(main.map(({shown}) => shown), [true, false, true]);
});
