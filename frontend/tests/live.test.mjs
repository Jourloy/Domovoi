import assert from "node:assert/strict";
import test from "node:test";
import {formatGigabytes, jobHref, programName, sortAsked, stopReason, takenSlots} from "../lib/live.ts";

test("a job leads to its issue, a part of a model to the model, an analysis to its report", () => {
	assert.equal(jobHref("home", {id: "DOM-12", kind: "work"}), "/w/home/issue/DOM-12");
	assert.equal(jobHref("home", {id: "DOM-12#2", kind: "model"}), "/w/home/issue/DOM-12");
	assert.equal(jobHref("home", {id: "5f0c", kind: "analysis"}), "/w/home/analysis/5f0c");
});

test("a command is on its way until the computer shows it done, and lost after half a minute", () => {
	const live = {running: [{id: "DOM-1", stopping: false}, {id: "DOM-2", stopping: true}], queue: [{id: "DOM-4"}, {id: "DOM-5"}]};
	const now = 100_000;
	const asked = [
		{action: "stop", job: "DOM-1", at: now - 1000},
		{action: "stop", job: "DOM-2", at: now - 1000},
		{action: "stop", job: "DOM-3", at: now - 1000},
		{action: "start", job: "DOM-4", at: now - 1000},
		{action: "start", job: "DOM-5", at: now - 30_000},
		{action: "start", job: "DOM-6", at: now - 30_000},
	];
	const {waiting, lost} = sortAsked(asked, live, now);
	assert.deepEqual(waiting.map(item => item.job), ["DOM-1", "DOM-4"]);
	assert.deepEqual(lost.map(item => item.job), ["DOM-5"]);
});

test("a run asked to wrap up goes on, so the command is done once the computer says it has been told", () => {
	const live = {running: [{id: "DOM-1", wrapUp: "ready"}, {id: "DOM-2", wrapUp: "asked"}], queue: []};
	const asked = ["DOM-1", "DOM-2", "DOM-3"].map(job => ({action: "wrapUp", job, at: 0}));
	assert.deepEqual(sortAsked(asked, live, 1000).waiting.map(item => item.job), ["DOM-1"]);
	assert.deepEqual(sortAsked(asked, live, 30_000).lost.map(item => item.job), ["DOM-1"]);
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
