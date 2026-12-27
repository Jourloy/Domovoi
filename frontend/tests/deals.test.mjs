import assert from "node:assert/strict";
import test from "node:test";
import {dealColumns, dealStages, dealTotals, dealWaitsFor, formatAmount, parseAmount, reminderOn} from "../lib/deals.ts";
import {issueKind, issuePage} from "../lib/issues.ts";
import {sorterOf} from "../lib/roles.ts";

const me = {id: "me", name: "Me", kind: "human"};
const agent = {id: "agent", name: "Claude", kind: "app"};
const deal = (stage, extra = {}) => ({id: stage, stage, stageAt: "2026-01-01T00:00:00Z", assignee: null, questionId: null, remindAt: null, ...extra});

test("a request waits for a person until somebody has taken it", () => {
	const waits = (stage, extra) => dealWaitsFor(deal(stage, extra), "me");
	assert.ok(waits("new"));
	assert.ok(waits("sorted", {assignee: me}));
	assert.ok(!waits("new", {assignee: agent}), "an agent sorts it out");
	assert.ok(!waits("sorted", {assignee: {...me, id: "other"}}));
	for (const stage of ["talks", "offer", "won", "lost"]) assert.ok(!waits(stage, {assignee: me}), stage);
	assert.ok(waits("talks", {assignee: me, remindAt: "2026-01-02T00:00:00Z"}), "it is time to write");
	assert.ok(!waits("talks", {assignee: me, remindAt: "2999-01-02T00:00:00Z"}));
	assert.ok(!waits("talks", {assignee: {...me, id: "other"}, remindAt: "2026-01-02T00:00:00Z"}));
	assert.ok(waits("offer", {assignee: agent, questionId: "comment"}), "a question waits for everybody");
});

test("the board shows what waits longest first, and the latest of the closed ones", () => {
	const at = (id, stage, day, remindAt = null) => deal(stage, {id, remindAt, stageAt: `2026-01-0${day}T00:00:00Z`});
	const columns = dealColumns([at("due", "talks", 4, "2026-01-05T00:00:00Z"), at("b", "talks", 2), at("a", "talks", 1), at("old", "won", 1), at("fresh", "won", 3)]);
	assert.deepEqual(columns.map(column => column.stage), dealStages);
	const ids = stage => columns.find(column => column.stage === stage).deals.map(item => item.id);
	assert.deepEqual(ids("talks"), ["due", "a", "b"]);
	assert.deepEqual(ids("won"), ["fresh", "old"]);
});

test("a deal has a page of its own", () => {
	const issue = {kind: "deal", deal: {stage: "new"}};
	assert.equal(issueKind(issue), "deal");
	assert.equal(issuePage(issue), "deal");
});

test("requests go to sales, then to the lead", () => {
	const role = (skill, extra = {}) => ({id: skill, skill, enabled: true, hands: [{agentId: "agent", model: ""}], ...extra});
	assert.equal(sorterOf([role("lead"), role("sales")]).id, "sales");
	assert.equal(sorterOf([role("lead"), role("sales", {enabled: false})]).id, "lead");
	assert.equal(sorterOf([role("sales", {hands: []})]), undefined);
});

test("a reminder comes in the morning of the chosen day", () => {
	const at = new Date(reminderOn("2027-03-05"));
	assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours()], [2027, 2, 5, 9]);
});

test("sums are counted for each currency by itself, to a cent", () => {
	const of = (value, currency) => ({amount: {value, currency}});
	assert.deepEqual(dealTotals([of(0.1, "USD"), of(0.2, "USD"), {amount: null}, of(5, "EUR")]), [
		{currency: "EUR", value: 5},
		{currency: "USD", value: 0.3},
	]);
	assert.deepEqual(dealTotals([{amount: null}]), []);
	assert.equal(formatAmount({value: 1500, currency: "USD"}), "$1,500");
	assert.equal(formatAmount({value: 1500.5, currency: "USD"}), "$1,500.50");
});

test("an amount is typed with spaces and either mark, and a doubtful one is not guessed", () => {
	for (const [text, value] of [["1500", 1500], [" 1 500,50 ", 1500.5], ["1\u00a0500.5", 1500.5], ["0", 0]]) assert.equal(parseAmount(text), value, text);
	for (const text of ["", "1.500", "1,500", "1,500.50", "-5", "5 USD", "1e5", "9999999999999"]) assert.equal(parseAmount(text), null, text);
});
