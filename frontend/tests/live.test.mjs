import assert from "node:assert/strict";
import test from "node:test";
import {formatGigabytes, jobHref, programName, sharedQueue, sortAsked, stopReason, takenSlots} from "../lib/live.ts";

test("a job leads to its issue, a part of a model to the model, an analysis to its report", () => {
	assert.equal(jobHref("home", {id: "DOM-12", kind: "work"}), "/w/home/issue/DOM-12");
	assert.equal(jobHref("home", {id: "DOM-12#2", kind: "model"}), "/w/home/issue/DOM-12");
	assert.equal(jobHref("home", {id: "5f0c", kind: "analysis"}), "/w/home/analysis/5f0c");
});

test("a command is on its way until the computer shows it done, and lost after half a minute", () => {
	const live = {running: [{id: "DOM-1", stopping: false}, {id: "DOM-2", stopping: true}], queue: [{id: "DOM-4"}, {id: "DOM-5"}]};
	const now = 100_000;
	const asked = [
		{action: "stop", job: "DOM-1", computer: "mac", at: now - 1000},
		{action: "stop", job: "DOM-2", computer: "mac", at: now - 1000},
		{action: "stop", job: "DOM-3", computer: "mac", at: now - 1000},
		{action: "start", job: "DOM-4", computer: "mac", at: now - 1000},
		{action: "start", job: "DOM-5", computer: "mac", at: now - 30_000},
		{action: "start", job: "DOM-6", computer: "mac", at: now - 30_000},
	];
	const {waiting, lost} = sortAsked(asked, [{id: "mac", live}], now);
	assert.deepEqual(waiting.map(item => item.job), ["DOM-1", "DOM-4"]);
	assert.deepEqual(lost.map(item => item.job), ["DOM-5"]);
});

test("a run asked to wrap up goes on, so the command is done once the computer says it has been told", () => {
	const live = {running: [{id: "DOM-1", wrapUp: "ready"}, {id: "DOM-2", wrapUp: "asked"}], queue: []};
	const asked = ["DOM-1", "DOM-2", "DOM-3"].map(job => ({action: "wrapUp", job, computer: "mac", at: 0}));
	assert.deepEqual(sortAsked(asked, [{id: "mac", live}], 1000).waiting.map(item => item.job), ["DOM-1"]);
	assert.deepEqual(sortAsked(asked, [{id: "mac", live}], 30_000).lost.map(item => item.job), ["DOM-1"]);
});

test("a command waits for the computer it was sent to", () => {
	const told = [{id: "mac", live: {running: [], queue: []}}, {id: "pc", live: {running: [], queue: [{id: "DOM-1"}]}}];
	const asked = ["mac", "pc", "gone"].map(computer => ({action: "start", job: "DOM-1", computer, at: 0}));
	assert.deepEqual(sortAsked(asked, told, 1000).waiting.map(item => item.computer), ["pc", "gone"]);
	assert.deepEqual(sortAsked(asked, told, 30_000).lost.map(item => item.computer), ["pc", "gone"]);
});

test("all computers take from one queue, and an issue leaves it once one of them has it", () => {
	const jobs = list => list.map(([id, state]) => ({id, state}));
	const mac = {running: [{id: "DOM-1"}], queue: jobs([["DOM-2", "agent_limit"], ["DOM-3", "home"], ["DOM-5", "no_folder"], ["DOM-6", "unfit"], ["DOM-8", "unfit"], ["DOM-9", "waits"]])};
	const pc = {running: [], queue: jobs([["DOM-1", "elsewhere"], ["DOM-2", "next"], ["DOM-4", "waits"], ["DOM-3", "waits"], ["DOM-7", "elsewhere"], ["DOM-8", "waits"], ["DOM-9", "waits"]])};
	const shared = sharedQueue([{id: "mac", live: mac}, {id: "pc", live: pc}]);
	assert.deepEqual(shared.map(({id, state, computers}) => [id, state, computers]), [
		["DOM-2", "next", ["pc", "mac"]],
		["DOM-4", "waits", ["pc"]],
		["DOM-3", "waits", ["pc", "mac"]],
		["DOM-5", "no_folder", []],
		["DOM-6", "unfit", []],
		["DOM-8", "waits", ["pc"]],
		["DOM-9", "waits", ["mac", "pc"]],
	]);
});

test("memory is in gigabytes and a program goes without .exe", () => {
	assert.equal(formatGigabytes(12.44 * 1024 ** 3), "12.4");
	assert.equal(programName("Unity.exe"), "Unity");
});

test("slots are counted by what each program takes, and an older app tells only of those that take all", () => {
	const taken = (...running) => takenSlots({slots: 3, running});
	assert.equal(taken(), 0);
	assert.equal(taken({exclusive: false, slots: 2}, {exclusive: false, slots: 1}), 3);
	assert.equal(taken({exclusive: false, slots: null}, {exclusive: false}), 2);
	assert.equal(taken({exclusive: true}), 3);
});

test("a stopped agent shows only the reason, without the signature and the advice", () => {
	const failed = "Domovoi: Codex failed on this issue twice in a row and will not try again by itself. Last reason: no space left.\n\nReply here to start it again.";
	assert.equal(stopReason(failed), "no space left.");
	assert.equal(stopReason("Domovoi: Codex finished without handing the video on. Reply here to have it go on."), "Codex finished without handing the video on.");
});
