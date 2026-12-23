import assert from "node:assert/strict";
import test from "node:test";
import {agentRows, calendarDays, calendarStart, hourTicks, level, runHref, shiftDay, spanOf} from "../lib/run-activity.ts";

const now = new Date(2026, 11, 20, 9, 30); // a Sunday

test("the calendar is 26 weeks from a Monday to today, with empty days in place", () => {
	const days = calendarDays([{day: "2026-12-19", runs: 3, tokens: 10}], now);
	assert.equal(calendarStart(now).getDay(), 1);
	assert.equal(days.length, 26 * 7);
	assert.deepEqual(days.at(-1), {day: "2026-12-20", runs: 0, tokens: 0});
	assert.deepEqual(days.at(-2), {day: "2026-12-19", runs: 3, tokens: 10});
	assert.equal(calendarDays([], new Date(2026, 11, 21, 0, 5)).length, 25 * 7 + 1);
});

test("a day is as dark as its share of the busiest one", () => {
	assert.deepEqual([0, 1, 25, 26, 100].map(value => level(value, 100)), [0, 1, 1, 2, 4]);
	assert.equal(level(0, 0), 0);
});

test("a span is a local day or the last 24 hours, with the hours of the clock on it", () => {
	const day = spanOf("2026-12-19", now);
	assert.deepEqual(day, {from: new Date(2026, 11, 19), to: new Date(2026, 11, 20)});
	assert.deepEqual(hourTicks(day).map(tick => tick.label), ["00:00", "03:00", "06:00", "09:00", "12:00", "15:00", "18:00", "21:00", "00:00"]);
	const last = spanOf(null, now);
	assert.equal(last.to - last.from, 86_400_000);
	assert.equal(hourTicks(last)[0].label, "12:00");
	assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
});

const run = (agent, from, to, more) => ({
	issue: "DOM-1",
	title: "Issue",
	kind: "work",
	project: null,
	agentId: agent,
	agent,
	startedAt: new Date(2026, 11, 19, ...from).toISOString(),
	endedAt: new Date(2026, 11, 19, ...to).toISOString(),
	ok: true,
	tokens: 1,
	...more,
});

test("runs at once take lanes, one after another share a lane, and a run from the day before is cut", () => {
	const rows = agentRows(
		[run("Codex", [-2], [6]), run("Claude", [1], [2]), run("Codex", [3], [9]), run("Codex", [6], [7]), run("Codex", [23, 59, 50], [23, 59, 59])],
		spanOf("2026-12-19", now)
	);
	assert.deepEqual(rows.map(row => [row.name, row.lanes]), [["Claude", 1], ["Codex", 2]]);
	const bars = rows[1].bars;
	assert.deepEqual(bars.map(bar => bar.lane), [0, 1, 0, 0]);
	assert.deepEqual([bars[0].left, bars[0].width], [0, 25]);
	assert.ok(bars[3].width > 0.5 && bars[3].left + bars[3].width <= 100);
});

test("short runs close together are one bar, those that failed apart, and do not take lanes of their own", () => {
	const short = (minute, ok) => run("Claude", [12, minute], [12, minute, 20], {ok});
	const burst = [...Array.from({length: 20}, (_, i) => short(i, false)), short(20, true), short(21, true)];
	const [row] = agentRows([run("Claude", [10], [14]), ...burst, short(59, false)], spanOf("2026-12-19", now));
	assert.deepEqual(row.bars.map(bar => [bar.runs.length, bar.runs[0].ok]), [[1, true], [20, false], [2, true], [1, false]]);
	assert.deepEqual(row.bars.map(bar => bar.lane), [0, 1, 2, 1]);
	assert.equal(row.lanes, 3);

	const [last] = agentRows([run("Codex", [23, 58], [23, 59]), run("Codex", [23, 59], [23, 59, 30])], spanOf("2026-12-19", now));
	assert.ok(last.bars[0].left + last.bars[0].width <= 100);
});

test("a run leads to its issue or analysis, and nowhere when the issue is gone", () => {
	assert.equal(runHref("acme", {issue: "DOM-12#2", kind: "model", title: "Rug"}), "/w/acme/issue/DOM-12");
	assert.equal(runHref("acme", {issue: "abc", kind: "analysis", title: null}), "/w/acme/analysis/abc");
	assert.equal(runHref("acme", {issue: "DOM-3", kind: "work", title: null}), null);
});
