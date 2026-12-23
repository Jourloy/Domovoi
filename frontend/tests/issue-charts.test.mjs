import assert from "node:assert/strict";
import test from "node:test";
import {averages, band, issueFlow, priceScales, scored} from "../lib/issue-charts.ts";

const issue = (agent, outcome, more) => ({
	identifier: "DOM-1",
	title: "Issue",
	project: null,
	agentId: agent,
	agent,
	outcome,
	score: null,
	tokens: 1000,
	ms: 1,
	...more,
});
const many = (count, ...args) => Array.from({length: count}, () => issue(...args));

test("issues flow from agents to outcomes, and only outcomes with issues are drawn", () => {
	const flow = issueFlow([...many(6, "Codex", "accepted"), ...many(2, "Claude", "returned"), ...many(2, "Claude", "accepted")]);
	assert.deepEqual(flow.agents.map(({name, count, height}) => [name, count, height]), [["Claude", 4, 80], ["Codex", 6, 120]]);
	assert.deepEqual(flow.outcomes.map(({id, count, height}) => [id, count, height]), [["accepted", 8, 160], ["returned", 2, 40]]);
	// Bands leave and arrive one under another, within their nodes.
	const [claude, returned, codex] = flow.links;
	assert.deepEqual([returned.from - claude.from, codex.to - claude.to], [claude.height, claude.height]);
	assert.equal(codex.to + codex.height, flow.outcomes[0].y + flow.outcomes[0].height);
	assert.match(band(claude), /^M0 [\d.]+C.+Z$/);
});

test("one issue among hundreds is still seen, and names of small nodes do not overlap", () => {
	const flow = issueFlow([...many(500, "Codex", "accepted"), ...["returned", "waiting", "open", "canceled"].map(it => issue("Codex", it))]);
	const middles = flow.outcomes.map(({y, height}) => y + height / 2);
	assert.ok(flow.links.every(link => link.height >= 3));
	assert.ok(middles.slice(1).every((middle, i) => middle - middles[i] >= 25.9));
	assert.ok(middles.at(-1) + 12 <= flow.height);
});

test("tokens stand on a logarithmic scale that covers all of them", () => {
	const at = (...tokens) => priceScales(tokens.map(value => issue("Codex", "accepted", {score: 8, tokens: value})));
	assert.deepEqual(at(300_000, 4_000_000).tokens.map(tick => tick.value), [200_000, 500_000, 1_000_000, 2_000_000, 5_000_000]);
	assert.deepEqual(at(300, 4_000_000).tokens.map(tick => tick.value), [100, 1000, 10_000, 100_000, 1_000_000, 10_000_000]);
	const one = at(1_000_000);
	assert.deepEqual([one.x(1_000_000), one.tokens.length], [0, 2]);
	assert.deepEqual(one.scores.map(tick => [tick.value, tick.at]), [[6, 0], [7, 25], [8, 50], [9, 75], [10, 100]]);
	const low = priceScales([issue("Codex", "accepted", {score: 3.4})]);
	assert.deepEqual(low.scores.map(tick => tick.value), [2, 4, 6, 8, 10]);
});

test("only scored issues with known tokens have a price", () => {
	const list = scored([
		issue("Codex", "accepted", {score: 8, tokens: 100}),
		issue("Codex", "open", {score: 9, tokens: 300}),
		issue("Codex", "accepted", {score: 9, tokens: 0}),
		issue("Claude", "accepted"),
	]);
	assert.deepEqual(averages(list), [{id: "Codex", name: "Codex", count: 2, score: 8.5, tokens: 200}]);
});
