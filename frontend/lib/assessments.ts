import type {Assessment} from "./api";

/** The radar of a project's assessments: which of them can be compared, and where the points are. */

const sameCriteria = (item: Assessment, names: string[]) =>
	item.scores.length === names.length && item.scores.every(({name}, index) => name === names[index]);

/** The last assessment by the fixed criteria, or simply the last one, and the earlier ones by the same criteria. */
export function comparable(assessments: Assessment[], criteria: string[]): Assessment[] {
	const base = assessments.find(item => sameCriteria(item, criteria)) ?? assessments[0];
	if (!base) return [];
	const names = base.scores.map(({name}) => name);
	return assessments.filter(item => sameCriteria(item, names));
}

/** The point of a score on its axis, in percent of the square; the first axis goes up, the rest go clockwise. */
export function radarPoint(index: number, axes: number, score: number): {x: number; y: number} {
	const angle = (index / axes) * 2 * Math.PI - Math.PI / 2;
	return {x: 50 + Math.cos(angle) * score * 5, y: 50 + Math.sin(angle) * score * 5};
}

export const radarPolygon = (scores: number[]) =>
	scores
		.map((score, index) => radarPoint(index, scores.length, score))
		.map(({x, y}) => `${x.toFixed(2)},${y.toFixed(2)}`)
		.join(" ");

/** "+2", "−1", "0". */
export const change = (now: number, before: number) =>
	now === before ? "0" : `${now > before ? "+" : "−"}${Math.abs(now - before)}`;
