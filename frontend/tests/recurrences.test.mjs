import assert from "node:assert/strict";
import test from "node:test";
import {missesMonths, newSchedule, scheduleText} from "../lib/recurrences.ts";

const text = (unit, every, rest = {}) => scheduleText({unit, every, weekdays: [], startsOn: "2026-12-15", timeZone: "UTC", ...rest});
const plain = value => value.replaceAll("\u00a0", " ");

test("a schedule reads as a sentence", () => {
	assert.equal(text("day", 1), "Every day");
	assert.equal(plain(text("day", 3)), "Every 3 days");
	assert.equal(text("week", 1, {weekdays: [1]}), "Every week on Mondays");
	assert.equal(plain(text("week", 2, {weekdays: [1, 3, 5]})), "Every 2 weeks on Mondays, Wednesdays, and Fridays");
	assert.equal(text("week", 1, {weekdays: [1, 2, 3, 4, 5]}), "Every week on weekdays");
	assert.equal(text("month", 1), "Every month on the 15th");
	assert.equal(plain(text("month", 6, {startsOn: "2026-12-01"})), "Every 6 months on the 1st");
});

test("a new schedule starts on the given day and its weekday", () => {
	// 2026-12-20 is a Sunday, 2026-12-21 a Monday.
	assert.deepEqual(newSchedule("week", "2026-12-20").weekdays, [7]);
	assert.deepEqual(newSchedule("week", "2026-12-21").weekdays, [1]);
	assert.deepEqual(newSchedule("month", "2026-12-21").weekdays, []);
	assert.ok(newSchedule("day", "2026-12-21").timeZone);
});

test("only the 29th and later are missing from some months", () => {
	assert.equal(missesMonths(newSchedule("month", "2026-12-28")), false);
	assert.equal(missesMonths(newSchedule("month", "2026-12-29")), true);
	assert.equal(missesMonths(newSchedule("day", "2026-12-31")), false);
});
