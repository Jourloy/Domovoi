import assert from "node:assert/strict";
import test from "node:test";
import {change, comparable, radarPoint, radarPolygon} from "../lib/assessments.ts";
import {programRows, pulseHours, pulsePaths, pulseSteps} from "../lib/pulse.ts";
import {HEADER, tokenMap, treemap} from "../lib/token-map.ts";

const assessment = (id, ...names) => ({id, scores: names.map(name => ({name, score: 5, reason: ""}))});

test("assessments are compared only by the same criteria, the fixed ones first", () => {
	const own = assessment("own", "x", "y", "z");
	const list = [own, assessment("new", "a", "b", "c"), assessment("old", "a", "b", "c")];
	assert.deepEqual(comparable(list, ["a", "b", "c"]).map(item => item.id), ["new", "old"]);
	assert.deepEqual(comparable(list, ["d", "e", "f"]).map(item => item.id), ["own"]);
	assert.deepEqual(comparable([], ["a"]), []);
	assert.deepEqual([change(8, 6), change(5, 6), change(5, 5)], ["+2", "−1", "0"]);
});

test("the first axis of the radar goes up and a full score reaches the edge", () => {
	assert.deepEqual(radarPoint(0, 4, 10), {x: 50, y: 0});
	assert.equal(radarPolygon([10, 10, 10, 0]), "50.00,0.00 100.00,50.00 50.00,100.00 50.00,50.00");
});

test("the rectangles of the map are as large as their tokens and fill it without overlaps", () => {
	const placed = treemap([6, 6, 4, 3, 2, 2, 1].map(tokens => ({tokens})), {x: 0, y: 0, width: 600, height: 400});
	for (const item of placed) {
		assert.ok(Math.abs(item.width * item.height - item.tokens * 10_000) < 1e-6);
		assert.ok(Math.max(item.width / item.height, item.height / item.width) < 3);
		assert.ok(item.x >= 0 && item.y >= 0 && item.x + item.width <= 600.001 && item.y + item.height <= 400.001);
	}
	for (const a of placed) {
		for (const b of placed) {
			const apart = a.x + a.width <= b.x + 1e-6 || b.x + b.width <= a.x + 1e-6 || a.y + a.height <= b.y + 1e-6 || b.y + b.height <= a.y + 1e-6;
			assert.ok(a === b || apart);
		}
	}
	assert.deepEqual(treemap([], {x: 0, y: 0, width: 1, height: 1}), []);
});

test("kinds of work lie inside their project, under its name", () => {
	const cell = (projectId, kind, tokens) => ({projectId, project: projectId, kind, runs: 1, tokens});
	const [first, second] = tokenMap([cell("a", "work", 50), cell(null, "analysis", 30), cell("a", "groom", 20)], 600, 400);
	assert.deepEqual([first.id, first.tokens, first.cells.length, first.named], ["a", 70, 2, true]);
	assert.equal(first.cells[0].y, HEADER);
	assert.deepEqual([second.id, second.name], ["", null]);
});

const from = new Date("2026-12-19T10:00:00Z");
const span = {from, to: new Date("2026-12-20T10:00:00Z")};
const point = (minute, cpu, programs = []) => ({
	at: new Date(from.getTime() + minute * 60_000).toISOString(),
	cpu,
	memory: 50,
	gpu: null,
	programs: programs.map(([job, program]) => ({job, program})),
});

test("the load is averaged by five minutes and breaks where the app was off", () => {
	const steps = pulseSteps([point(0, 20), point(4, 40), point(5, 10), point(60, 100)], span);
	assert.equal(steps.length, 288);
	assert.deepEqual(steps.slice(0, 3).map(step => step.cpu), [30, 10, null]);
	assert.equal(steps[0].gpu, null);
	assert.equal(pulsePaths(steps, "cpu").line, "M0 70L1 70L1 90L2 90M12 0L13 0");
	assert.equal(pulsePaths(steps, "gpu").line, "");
});

test("minutes of a program join into bars, programs at once stand in lanes", () => {
	const both = [["DOM-1", "blender"], ["DOM-2", "blender"]];
	const [row] = programRows([point(0, 1, both), point(1, 1, both), point(3, 1, [["DOM-1", "blender"]]), point(90, 1, [["DOM-1", "blender"]])], span);
	assert.equal(row.lanes, 2);
	assert.deepEqual(row.bars.map(bar => [bar.job, (bar.to - bar.from) / 60_000, bar.lane]), [["DOM-1", 4, 0], ["DOM-2", 2, 1], ["DOM-1", 1, 0]]);
});

test("hours have the average and the peak, the latest first", () => {
	const [last, first] = pulseHours([point(0, 20), point(1, 40, [["DOM-1", "godot"]]), point(60, 5)]);
	assert.deepEqual(last.cpu, {average: 5, peak: 5});
	assert.deepEqual([first.cpu, first.gpu, first.programs], [{average: 30, peak: 40}, null, ["godot"]]);
});
