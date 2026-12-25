import assert from "node:assert/strict";
import test from "node:test";
import {EXAMPLE, buildNote, copyNote, latestBuilds} from "../lib/test-builds.ts";

const PC = {id: "1", name: "PC", online: true};
const MAC = {id: "2", name: "MacBook", online: true};
const build = changes => ({id: "b", name: "macOS", state: "waiting", computer: PC, step: 0, steps: 0, note: "", size: 5_000_000, copies: [], ...changes});
const copy = changes => ({state: "ready", received: 0, note: "", computer: MAC, ...changes});

test("a build says what it waits for", () => {
	assert.match(buildNote(build({computer: null})), /right system/);
	assert.match(buildNote(build({state: "approval"})), /Allow.*“PC”/);
	assert.equal(buildNote(build({state: "running", step: 1, steps: 2})), "Command 1 of 2.");
	assert.match(buildNote(build({state: "running", computer: {...PC, online: false}})), /offline/);
	assert.equal(buildNote(build({state: "failed", note: "Command 1 of 2 exited with code 6"})), "Command 1 of 2 exited with code 6");
	assert.equal(buildNote(build({state: "done"})), "");
});

test("a copy says where it is and what is in the way", () => {
	const done = build({state: "done"});
	assert.equal(copyNote(copy({state: "done"}), done), "Ready on “MacBook”");
	assert.match(copyNote(copy({received: 2_000_000}), done), /On its way to “MacBook”: 2.MB of 5.MB/);
	assert.match(copyNote(copy({computer: {...MAC, online: false}, note: "old"}), done), /“MacBook” is offline/);
	assert.match(copyNote(copy({note: "Not enough space"}), done), /“MacBook”: Not enough space/);
	assert.match(copyNote(copy({state: "waiting"}), build({computer: {...PC, online: false}})), /waits for “PC”/);
});

test("an issue shows only the newest build of each kind", () => {
	const list = [build({id: "3"}), build({id: "2", name: "Windows"}), build({id: "1"})];
	assert.deepEqual(latestBuilds(list).map(({id}) => id), ["3", "2"]);
});

test("the example on the page is a file the app accepts", () => {
	const [one] = JSON.parse(EXAMPLE).builds;
	assert.ok(one.name && one.os === "windows" && one.steps.length && one.result && !one.result.startsWith("/"));
});
