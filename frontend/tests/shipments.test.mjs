import assert from "node:assert/strict";
import test from "node:test";
import {EXAMPLE, shipmentIssue, targetNote} from "../lib/shipments.ts";

const target = changes => ({
	name: "macOS",
	state: "waiting",
	check: false,
	computer: {id: "1", name: "MacBook", online: true},
	step: 0,
	steps: 0,
	note: "",
	...changes,
});

test("a target says what it waits for", () => {
	assert.equal(targetNote(target({})), "Starts soon.");
	assert.match(targetNote(target({check: true})), /when all platforms are ready/);
	assert.match(targetNote(target({computer: {id: "1", name: "MacBook", online: false}})), /“MacBook” is offline/);
	assert.match(targetNote(target({computer: null})), /disconnected/);
	assert.match(targetNote(target({state: "approval"})), /Allow.*“MacBook”/);
	assert.equal(targetNote(target({state: "running", step: 2, steps: 5})), "Command 2 of 5.");
	assert.equal(targetNote(target({state: "running", steps: 5, note: "Preparing a copy of the project"})), "Preparing a copy of the project.");
	assert.equal(targetNote(target({state: "failed", note: "Command 1 of 5 exited with code 6"})), "Command 1 of 5 exited with code 6");
	assert.equal(targetNote(target({state: "done"})), "");
});

test("an issue about a failed release carries the end of the log, which cannot break out of its block", () => {
	const shipment = {commit: {sha: "a".repeat(40), subject: "Fix rugs"}};
	const {title, description} = shipmentIssue(shipment, [{target: target({note: "code 6"}), log: `${"x".repeat(9000)}\n\`\`\`\nno identity\n`}]);
	assert.equal(title, "Fix the release: macOS");
	assert.match(description, /`aaaaaaa` “Fix rugs”/);
	assert.match(description, /\n````\nx+\n```\nno identity\n````\n/);
	assert.ok(description.length < 7000);
});

test("the example on the page is a file the app accepts", () => {
	const file = JSON.parse(EXAMPLE);
	assert.deepEqual(file.targets.map(({os}) => os), ["windows", "macos"]);
	assert.ok(file.targets.every(({name, steps}) => name && steps.length));
});
