import assert from "node:assert/strict";
import test from "node:test";
import {changeText, chartScale, chartTicks, commitUrl, formatMeasured, isMeasured, issueAbout, linesOf} from "../lib/measurements.ts";

const plain = value => value.replaceAll("\u00a0", " ");
const sha = "a".repeat(40);

test("numbers read with their unit and no false precision", () => {
	assert.equal(plain(formatMeasured({unit: "ms"}, 9.104)), "9.1 ms");
	assert.equal(plain(formatMeasured({unit: "mb"}, 412.4)), "412 MB");
	assert.equal(formatMeasured({unit: "score"}, 0.125), "0.13");
	assert.equal(changeText(60, 48), "−20%");
	assert.equal(changeText(50, 60), "+20%");
	assert.equal(changeText(0, 0.2), "");
});

test("only measurements of one line are shown together, the latest line first", () => {
	const item = (id, line) => ({id, line, computer: "Mac", scenario: Number(line)});
	const lines = linesOf([item("a", "1"), item("b", "2"), item("c", "1"), item("d", "2")]);
	assert.deepEqual(lines.map(line => [line.name, line.items.map(one => one.id)]), [
		["Mac · scenario 2", ["b", "d"]],
		["Mac · scenario 1", ["a", "c"]],
	]);
});

test("the noise of a steady metric stays flat on the chart", () => {
	assert.deepEqual(chartScale([410, 410]), [369, 451]);
	assert.deepEqual(chartScale([40, 100]), [40, 100]);
	assert.deepEqual(chartScale([0, 0]), [0, 0]);
	assert.deepEqual(chartTicks([894, 1403]), [800, 1000, 1200, 1400, 1600]);
	assert.deepEqual(chartTicks([0.04, 0.12]), [0.04, 0.06, 0.08, 0.1, 0.12]);
	assert.deepEqual(chartTicks([0, 0]), [0, 1]);
});

test("a commit has an address only on GitHub", () => {
	assert.equal(commitUrl("https://github.com/me/game.git", sha), `https://github.com/me/game/commit/${sha}`);
	assert.equal(commitUrl("https://github.com/me/game/", sha), `https://github.com/me/game/commit/${sha}`);
	assert.equal(commitUrl("https://example.com/me/game", sha), null);
	assert.equal(commitUrl(null, sha), null);
});

test("projects of another type have nothing to measure", () => {
	assert.deepEqual(["game", "app", "site", "other", null].map(isMeasured), [true, true, true, false, false]);
});

test("an issue about a worse metric names the numbers and the commit", () => {
	const metric = {id: "lcp", name: "Load time", unit: "ms", better: "lower"};
	const item = {
		commit: {sha, subject: "Now"},
		computer: "Mac",
		values: {lcp: {value: 3000, before: {value: 2000, verdict: "worse"}}},
		culprits: [{metric: "lcp", commit: {sha: "b".repeat(40), subject: "Add a carousel"}}],
	};
	const {title, description} = issueAbout(metric, item);
	assert.equal(title, "Fix regression: Load time");
	assert.match(plain(description), /2,000 ms → 3,000 ms/);
	assert.match(description, /b{40}` Add a carousel/);
});
