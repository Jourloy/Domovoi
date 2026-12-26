import assert from "node:assert/strict";
import test from "node:test";
import {bulkPatches, draftTitle, issueGroups, issueKind, issuePage, openBlockers, readReport, reviewPassed, scoreSummary, scoreTone} from "../lib/issues.ts";

test("the list keeps workflow pages and distinct model kinds, even at the same stage", () => {
	for (const kind of ["model", "animation", "set", "asset", "reference"]) {
		const item = {kind, model: {stage: "idea"}};
		assert.equal(issueKind(item), kind);
		assert.equal(issuePage(item), kind === "reference" ? "reference" : "model");
	}
	assert.equal(issuePage({video: {stage: "production"}}), "video");
	assert.equal(issuePage({kind: "goal"}), "issue");
	assert.equal(issueKind({evaluateProject: true}), "evaluation");
	assert.equal(issueKind({}), "task");
});

test("questions take precedence, active goals stand alone, closed goals stay in their status", () => {
	const goal = {kind: "goal", status: {type: "backlog"}};
	const asked = {...goal, questionId: "q"};
	const done = {...goal, status: {type: "completed"}};
	const canceled = {...goal, status: {type: "canceled"}};
	const task = {kind: "task", status: goal.status};
	assert.deepEqual(issueGroups([task, goal, asked, done, canceled]), {waiting: [asked], unseen: [], goals: [goal], regular: [task, done, canceled]});
});

test("finished issues nobody has opened stand apart and stay in their status too", () => {
	const task = {id: "a", kind: "task", status: {type: "completed"}};
	const fresh = {...task, id: "b", unseen: true};
	const goal = {...fresh, id: "c", kind: "goal"};
	assert.deepEqual(issueGroups([task, fresh, goal]), {waiting: [], unseen: [fresh, goal], goals: [], regular: [task, fresh, goal]});
	const handed = {...goal, status: {type: "started"}};
	assert.deepEqual(issueGroups([handed]), {waiting: [], unseen: [handed], goals: [handed], regular: []});
});

test("an issue waits only for blockers that are still open, and an older API names none", () => {
	const blocker = type => ({identifier: type, status: {type}});
	const blockedBy = ["backlog", "unstarted", "started", "completed", "canceled"].map(blocker);
	assert.deepEqual(openBlockers({blockedBy}).map(item => item.identifier), ["backlog", "unstarted", "started"]);
	assert.deepEqual(openBlockers({}), []);
});

test("a high average cannot hide a failing criterion", () => {
	assert.deepEqual(scoreSummary([10, 10, 8]), {average: "9.3", lowest: 8, passed: false});
	assert.equal(scoreSummary([10, 9, 9]).passed, true);
	assert.deepEqual([0, 4, 5, 8, 9, 10].map(scoreTone), ["danger", "danger", "warning", "warning", "success", "success"]);
});

test("only complete, unedited assessment comments become cards and older reports retain follow-up questions", () => {
	const report = {kind: "project", scores: [
		{name: "Меню", score: 4, reason: "Кнопка не видна."},
		{name: "Текст", score: 9, reason: "Читается."},
		{name: "Звук", score: 10, reason: "Чистый."},
	], note: "Повторить проверку?"};
	const body = "**Оценка проекта · Нужны доработки**\n\nСредний балл 7.7 из 10. Для хорошего результата каждый балл должен быть выше 8.\n\n" +
		"- **Меню · 4/10** — Кнопка не видна.\n- **Текст · 9/10** — Читается.\n- **Звук · 10/10** — Чистый.\n\n" +
		"В первую очередь стоит проверить «Меню» (4 из 10).\n\nПовторить проверку?";
	assert.deepEqual(readReport({evaluation: true, body}), report);
	assert.equal(readReport({evaluation: true, report, body: "other format"}), report);
	assert.equal(readReport({evaluation: true, body: body.replace("4/10", "11/10")}), null);
	assert.equal(readReport({evaluation: true, body, editedAt: "today"}), null);
	assert.equal(readReport({body}), null);
});

test("a review passes when its average, in tenths, reaches the project's bar", () => {
	// (9 + 7 + 6) / 3 = 7.33, shown and compared as 7.3.
	assert.equal(reviewPassed([9, 7, 6], 7.3), true);
	assert.equal(reviewPassed([9, 7, 6], 7.4), false);
	assert.equal(reviewPassed([4, 10, 10], 8), true);
});

test("by the minimum rule every score has to reach the project's bar", () => {
	// The average 7.3 is above 6.5, but 6 is not.
	assert.equal(reviewPassed([9, 7, 6], 6.5, "minimum"), false);
	assert.equal(reviewPassed([9, 7, 6], 6, "minimum"), true);
	assert.equal(reviewPassed([4, 10, 10], 8, "minimum"), false);
});

test("a bulk change skips issues that already have the value and leaves videos and models to their pages", () => {
	const status = id => ({id, type: "started"});
	const task = {id: "1", status: status("a"), priority: 0, assignee: null, project: null, labels: [{id: "x"}]};
	const done = {...task, id: "2", status: status("b"), labels: []};
	const video = {...task, id: "3", video: {stage: "idea"}};
	const ids = result => result.patches.map(({issue, patch}) => [issue.id, patch]);

	assert.deepEqual(ids(bulkPatches([task, done, video], {statusId: "b"})), [["1", {statusId: "b"}]]);
	assert.equal(bulkPatches([task, done, video], {statusId: "b"}).locked, 1);
	assert.deepEqual(ids(bulkPatches([task, video], {priority: 2})), [["1", {priority: 2}], ["3", {priority: 2}]]);
	assert.deepEqual(ids(bulkPatches([task, done], {addLabel: "y"})), [["1", {labelIds: ["x", "y"]}], ["2", {labelIds: ["y"]}]]);
	assert.deepEqual(ids(bulkPatches([task, done], {removeLabel: "x"})), [["1", {labelIds: []}]]);
	assert.deepEqual(ids(bulkPatches([task], {assigneeId: null})), []);
});

test("an issue written in one field is called by its first words until an agent writes it up", () => {
	assert.equal(draftTitle("Fix the **login** page\n\nIt fails on a phone."), "Fix the login page");
	assert.equal(draftTitle("![shot.png](attachment:1)\n\n- See [the log](https://example.com) first"), "See the log first");
	assert.equal(draftTitle("![my \\[1\\].png](attachment:1)"), "my [1].png", "there is nothing but a file");
	assert.equal(draftTitle("```\npanic at main\n```"), "panic at main");
	assert.equal(draftTitle(" \n "), "");
	const long = draftTitle("слово ".repeat(100));
	assert.ok(long.length <= 80 && long.endsWith("слово…"));
	assert.equal([...draftTitle("😀字".repeat(500))].length, 80, "a text without spaces is cut too, and not inside a letter");
});
