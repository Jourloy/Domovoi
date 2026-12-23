import {GRAFFITI_GLYPHS, GRAFFITI_SPACE} from "./glyphs";

/**
 * The spray-paint tag (`index.tsx`), with no DOM and no React: the lettering, the can and the drips. The component owns the
 * canvas, the observers and the clock and calls the functions here, so the drawing can be run and looked at without a browser.
 *
 * Everything is a function of the text, the size of the grid and the seed. Nothing reads `Math.random` or the clock: the layout is made with a
 * seeded generator, and every dab of the can has its own generator seeded by its place in the sequence, so a reload, the server and a test see
 * the same tag, and painting the dabs one by one in time gives exactly the picture that painting them all at once gives.
 *
 * The picture is a grid of cells (the component shows one cell as 2 or 3 CSS pixels with no smoothing, 00.md section 9.1). A cell is empty or
 * one of three steps of one tone: the body of the paint (`BASE`), the lighter middle of a fat stroke (`HOT`) and the darker blob where the can
 * stopped or a drip ends (`DEEP`). Grain is single cells, so the soft overspray is a stipple and not a gradient.
 */

/** The steps of a cell: empty, and the three steps of the tone. A later dab never lowers a cell. */
export const GRAFFITI_BASE = 1;
export const GRAFFITI_HOT = 2;
export const GRAFFITI_DEEP = 3;

/** A move of the can: a disc of paint with overspray, a bead of a drip. */
export type GraffitiDab = {
	/** Milliseconds from the start of the tag. */
	t: number;
	/** The centre, in cells. */
	x: number;
	y: number;
	/** The radius of the solid core, in cells. */
	r: number;
	/** 0: the can is moving. 0.5: it slows (a bigger dab). 1: it stops (a bigger dab with a dark middle). */
	pool: number;
	/** How many grains of overspray the dab throws. */
	spray: number;
	/** The share of the radius that is the lighter middle: 0.58 for a stroke, 1 for a drip (all of it light). */
	core: number;
	/** The place in the sequence, the key of the generator of the grain. Set when the dabs are sorted. */
	index: number;
};

export type GraffitiTag = {
	/** In the order of time. */
	dabs: GraffitiDab[];
	/** The time of the last dab, ms. */
	total: number;
};

export type GraffitiFill = {
	/** The share of the width and of the height of the grid that the lettering may take. */
	x: number;
	y: number;
	/** How much steeper than the base slope the lines run (1 keeps -17 and -20 degrees; 1.22 gives -21 and -24); a narrow grid takes more, so the lettering grows. */
	slope: number;
	/** The thinnest stroke, as a radius in cells: on a small grid the stroke keeps this much, so the letters stay bold. */
	brush: number;
	/** How much of the overspray the can throws, 1 being the full cloud: a phone panel is small, so a full cloud would speckle every letter of the wordmark under it. */
	grain: number;
	/** Where the middle of the lettering sits on the height of the grid (0.5 is the middle); a smaller number lifts the tag and leaves the foot of the panel clear. */
	centre: number;
};

/** How long the lettering takes to spray, ms; the drips finish a little after it. */
export const GRAFFITI_SPRAY_MS = 2300;

/** The share of the cells just outside a stroke that are grain. */
const PEAK = 0.8;
/** The thickness of the fat stroke, as a share of the height of a letter (the radius). */
const BRUSH = 0.07;
/** The slope of the lines, radians: -17 and -20 degrees, then about the same two again for a third and a fourth line. */
const ANGLES = [-0.3, -0.35, -0.32, -0.37] as const;
/** The distance of a line from the one above, in heights of a letter, and how far a line is pushed along. */
const LINE_GAP = 1.5;
const LINE_INDENT = 0.35;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Seeded numbers                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

/** A generator of numbers in [0, 1) (mulberry32). */
function generator(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** One number from several: the key of a generator. */
function mix(...parts: number[]): number {
	let h = 0x9e3779b1;
	for (const part of parts) {
		h = Math.imul(h ^ (part | 0), 0x85ebca6b);
		h ^= h >>> 13;
		h = Math.imul(h, 0xc2b2ae35);
		h ^= h >>> 16;
	}
	return h >>> 0;
}

type Point = {x: number; y: number};

/* ------------------------------------------------------------------------------------------------------------------ */
/* The lettering                                                                                                        */
/* ------------------------------------------------------------------------------------------------------------------ */

type Path = {
	points: Point[];
	/** The line and the letter it belongs to (the swoosh has letter -1); decides the pause before the stroke. */
	line: number;
	letter: number;
};

/** A smooth curve through the control points (Catmull-Rom), as a run of points; a polyline stays as it is. */
function sample(stroke: Point[], smooth: boolean): Point[] {
	if (!smooth || stroke.length < 3) return stroke;
	const out: Point[] = [];
	const steps = 10;
	for (let index = 0; index < stroke.length - 1; index += 1) {
		const p0 = stroke[Math.max(0, index - 1)]!;
		const p1 = stroke[index]!;
		const p2 = stroke[index + 1]!;
		const p3 = stroke[Math.min(stroke.length - 1, index + 2)]!;
		for (let step = 0; step < steps; step += 1) {
			const t = step / steps;
			const t2 = t * t;
			const t3 = t2 * t;
			const at = (a: number, b: number, c: number, d: number) =>
				0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
			out.push({x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y)});
		}
	}
	out.push(stroke[stroke.length - 1]!);
	return out;
}

/**
 * The strokes of the text in the space of the tag (units of the height of a letter, y down): every letter is scaled, leaned, turned and
 * lifted by a little of its own, the letters overlap, the baseline wanders upward, and every line is turned by its own slope. The strokes come in
 * the order they are drawn: the lines from the top, the letters from the left, then the flourish under the last line.
 */
function letter(lines: readonly string[], seed: number, slope: number): Path[] {
	const paths: Path[] = [];
	let originX = 0;
	let originY = 0;
	let lastWidth = 0;
	let lastAngle: number = ANGLES[0] * slope;
	let lastOrigin: Point = {x: 0, y: 0};
	let drawn = 0;
	lines.forEach((text, lineIndex) => {
		const angle = ANGLES[lineIndex % ANGLES.length]! * slope;
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		if (lineIndex > 0) {
			const previous = ANGLES[(lineIndex - 1) % ANGLES.length]! * slope;
			// Down the previous line, and along it by the indent.
			originX += -Math.sin(previous) * LINE_GAP + Math.cos(previous) * LINE_INDENT;
			originY += Math.cos(previous) * LINE_GAP + Math.sin(previous) * LINE_INDENT;
		}
		let cursor = 0;
		let position = 0;
		for (const character of text.toUpperCase()) {
			if (character === " ") {
				cursor += GRAFFITI_SPACE * 0.85;
				continue;
			}
			const glyph = GRAFFITI_GLYPHS[character];
			if (!glyph) continue;
			const random = generator(mix(seed, lineIndex, position, 17));
			// A fast hand: each letter is its own size, leans its own way, sits a little high or low.
			const scaleX = 0.9 + random() * 0.24;
			const scaleY = 0.96 + random() * 0.2;
			const turn = (random() - 0.5) * 0.2;
			const lean = 0.06 + random() * 0.12;
			const lift = (random() - 0.5) * 0.16 - position * 0.014;
			const gap = 0.04 + random() * 0.12;
			const pivotX = (glyph.width * scaleX) / 2;
			const pivotY = 1 - scaleY / 2;
			const cosT = Math.cos(turn);
			const sinT = Math.sin(turn);
			for (const stroke of glyph.strokes) {
				const points: Point[] = [];
				for (let at = 0; at < stroke.points.length; at += 2) {
					// The hand shakes a little at every control point.
					const x = stroke.points[at]! * scaleX + (random() - 0.5) * 0.05;
					const y = 1 + (stroke.points[at + 1]! - 1) * scaleY + (random() - 0.5) * 0.05;
					const turnedX = pivotX + (x - pivotX) * cosT - (y - pivotY) * sinT;
					const turnedY = pivotY + (x - pivotX) * sinT + (y - pivotY) * cosT;
					const u = cursor + turnedX + lean * (1 - turnedY);
					const v = turnedY + lift;
					points.push({x: originX + u * cos - v * sin, y: originY + u * sin + v * cos});
				}
				paths.push({points: sample(points, stroke.smooth), line: lineIndex, letter: position});
			}
			cursor += glyph.width * scaleX + gap;
			position += 1;
			drawn += 1;
		}
		lastWidth = cursor;
		lastAngle = angle;
		lastOrigin = {x: originX, y: originY};
	});
	if (drawn > 0) paths.push(flourish(lastOrigin, lastAngle, lastWidth, lines.length - 1));
	return paths;
}

/** The underline under the last line: a long stroke that dips, rises and flicks up at the end. */
function flourish(origin: Point, angle: number, width: number, line: number): Path {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const along = (u: number, v: number): Point => ({x: origin.x + u * cos - v * sin, y: origin.y + u * sin + v * cos});
	const control: Point[] = [
		along(width * 0.1, 1.38),
		along(width * 0.38, 1.5),
		along(width * 0.7, 1.44),
		along(width * 0.92, 1.3),
		along(width * 0.99, 1.08),
	];
	return {points: sample(control, true), line, letter: -1};
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The can                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

/** How far the overspray of a dab of radius `r` reaches (the sigma of its Gaussian), in cells. */
const spread = (r: number) => r * 1.2 + 0.8;

/**
 * How many grains a dab of radius `r` throws. The dabs lie half a radius apart, so a point near the stroke is under about 2 / r of them; the count
 * makes about half of the cells just outside the core grain at any size of brush, so a thin stroke on a phone is not drowned in a cloud.
 */
function grains(r: number): number {
	const sigma = spread(r);
	// A thin stroke gets a little less, so the halo of a small brush stays a halo.
	const peak = PEAK * Math.min(1, 0.55 + r * 0.1);
	return Math.round((peak * 0.5 * r * Math.sqrt(2 * Math.PI) * sigma) / Math.exp(-(r * r) / (2 * sigma * sigma)));
}

/** A slow wandering number in about [-1, 1], from a sum of two waves with phases of the generator. */
function wander(random: () => number): (at: number) => number {
	const a = random() * 6.283;
	const b = random() * 6.283;
	return at => 0.55 * Math.sin(at * 0.9 + a) + 0.45 * Math.sin(at * 0.37 + b);
}

/** The time a point of a stroke is reached at, as a share of the stroke: slow at both ends (the can starts and stops), quick in the middle. */
const ease = (share: number) => share - 0.11 * Math.sin(share * Math.PI * 2);

type Stroke = {
	/** The dabs along the stroke; `t` is the share of the stroke (0 to 1, eased) until the times are set. */
	dabs: GraffitiDab[];
	/** The two dabs on the place where the can stops, a little after the stroke. */
	dwell: GraffitiDab[];
	length: number;
	line: number;
	letter: number;
	end: Point;
	pool: number;
};

/** Fits the strokes into the grid and walks the can along them, a dab every half radius; the times are set later. */
function walk(paths: Path[], cols: number, rows: number, seed: number, fill: GraffitiFill) {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const path of paths) {
		for (const point of path.points) {
			minX = Math.min(minX, point.x);
			minY = Math.min(minY, point.y);
			maxX = Math.max(maxX, point.x);
			maxY = Math.max(maxY, point.y);
		}
	}
	const margin = BRUSH * 1.5;
	const width = maxX - minX + margin * 2;
	const height = maxY - minY + margin * 2;
	// Cells per unit of the lettering: as big as the grid allows, so the tag scales with the panel.
	const scale = Math.min((cols * fill.x) / width, (rows * fill.y) / height);
	const centreX = (minX + maxX) / 2;
	const centreY = (minY + maxY) / 2;
	const toCell = (point: Point): Point => ({x: cols / 2 + (point.x - centreX) * scale, y: rows * fill.centre + (point.y - centreY) * scale});
	const radius = Math.max(fill.brush, BRUSH * scale);
	const spacing = Math.max(0.9, radius * 0.5);
	const strokes: Stroke[] = [];

	paths.forEach((path, pathIndex) => {
		const random = generator(mix(seed, pathIndex, 91));
		const points = path.points.map(toCell);
		// The length of the stroke, and the point at every step of the length.
		const cumulative = [0];
		for (let index = 1; index < points.length; index += 1) {
			cumulative.push(cumulative[index - 1]! + Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y));
		}
		const length = cumulative[cumulative.length - 1]!;
		if (length < 0.5) return;
		const count = Math.max(2, Math.round(length / spacing));
		const pressure = wander(random);
		const side = wander(random);
		const dabs: GraffitiDab[] = [];
		let segment = 0;
		for (let step = 0; step <= count; step += 1) {
			const share = step / count;
			const at = share * length;
			while (segment < points.length - 2 && cumulative[segment + 1]! < at) segment += 1;
			const from = points[segment]!;
			const to = points[segment + 1] ?? from;
			const span = cumulative[segment + 1]! - cumulative[segment]! || 1;
			const along = Math.min(1, Math.max(0, (at - cumulative[segment]!) / span));
			const dx = to.x - from.x;
			const dy = to.y - from.y;
			const norm = Math.hypot(dx, dy) || 1;
			// The hand drifts across the line a little, and the pressure changes the size.
			const drift = side(at / radius) * radius * 0.16;
			const x = from.x + dx * along - (dy / norm) * drift;
			const y = from.y + dy * along + (dx / norm) * drift;
			const r = radius * (0.9 + 0.17 * pressure(at / radius));
			dabs.push({t: ease(share), x, y, r, pool: 0, spray: Math.round(grains(r) * fill.grain), core: 0.58, index: 0});
		}
		// The can stops and starts: a bigger, wetter dab at the ends; sometimes the paint pools dark.
		const start = dabs[0]!;
		const end = dabs[dabs.length - 1]!;
		const startPool = random() < 0.15 ? 1 : 0.5;
		const endPool = random() < 0.3 ? 1 : 0.5;
		for (const [dab, pool, grow] of [
			[start, startPool, 1.3],
			[end, endPool, 1.5],
		] as const) {
			dab.pool = pool;
			dab.r *= grow;
			dab.spray = Math.round(dab.spray * 2.4);
		}
		// A dwell at the end: two more dabs on the same place, a little later and a little bigger.
		const dwell = [1.14, 1.26].map(grow => ({...end, r: end.r * grow, spray: Math.round(end.spray * 0.7)}));
		strokes.push({dabs, dwell, length, line: path.line, letter: path.letter, end: {x: end.x, y: end.y}, pool: endPool});
	});
	return {strokes, scale, radius};
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The tag                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

/** The pause before a stroke, ms: the can moves from a letter to the next one, and from a line to the next. */
function pauseBefore(previous: Stroke | undefined, stroke: Stroke): number {
	if (!previous) return 0;
	if (stroke.letter === -1) return 100;
	if (stroke.line !== previous.line) return 150;
	return stroke.letter === previous.letter ? 14 : 30;
}

/**
 * The whole tag for a grid of `cols` x `rows` cells: the dabs of the can in the order of time, `GRAFFITI_SPRAY_MS` for the lettering and a
 * little more for the last drips. The lettering is as big as `fill` allows and is centred on the grid.
 */
export function buildGraffiti(lines: readonly string[], cols: number, rows: number, seed: number, fill: GraffitiFill): GraffitiTag {
	const paths = letter(lines, seed, fill.slope);
	const walked = walk(paths, cols, rows, seed, fill);
	if (!walked || walked.strokes.length === 0) return {dabs: [], total: 0};
	const {strokes, scale} = walked;

	// Time: the pauses are fixed, the rest of the spray time is shared between the strokes by their length.
	let pauses = 0;
	let lengths = 0;
	strokes.forEach((stroke, index) => {
		pauses += pauseBefore(strokes[index - 1], stroke);
		lengths += stroke.length;
	});
	const perCell = Math.max(0, GRAFFITI_SPRAY_MS - pauses) / lengths;
	const dabs: GraffitiDab[] = [];
	const ends: {stroke: Stroke; t: number}[] = [];
	let clock = 0;
	strokes.forEach((stroke, index) => {
		clock += pauseBefore(strokes[index - 1], stroke);
		const duration = stroke.length * perCell;
		for (const dab of stroke.dabs) {
			dab.t = clock + dab.t * duration;
			dabs.push(dab);
		}
		stroke.dwell.forEach((dab, at) => {
			dab.t = clock + duration + 10 + at * 12;
			dabs.push(dab);
		});
		ends.push({stroke, t: clock + duration});
		clock += duration;
	});

	dripFrom(ends, dabs, cols, rows, seed, scale);

	dabs.sort((a, b) => a.t - b.t);
	dabs.forEach((dab, index) => {
		dab.index = index;
	});
	return {dabs, total: dabs[dabs.length - 1]!.t};
}

/** A heavy stroke end runs: 3 or 4 drips, from different places, going straight down and ending in a bead. */
function dripFrom(ends: {stroke: Stroke; t: number}[], dabs: GraffitiDab[], cols: number, rows: number, seed: number, scale: number) {
	const random = generator(mix(seed, 5, 303));
	const want = random() < 0.45 ? 4 : 3;
	const chosen: Point[] = [];
	const taken = new Set<number>();
	for (let tries = 0; tries < 80 && chosen.length < want; tries += 1) {
		const pick = Math.floor(random() * ends.length);
		if (taken.has(pick)) continue;
		const {stroke, t} = ends[pick]!;
		// A drip stays above the foot of the panel (the note of the offer stands there).
		const room = rows * 0.9 - stroke.end.y;
		const long = scale * (0.9 + random() * 1.4);
		const length = Math.min(long, room);
		// The paint runs from the dark ends and from low places; a drip near another one, or with no room under it, is dropped.
		if (length < Math.max(6, scale * 0.5)) continue;
		if (stroke.pool < 1 && random() < 0.6) continue;
		if (chosen.some(other => Math.abs(other.x - stroke.end.x) < scale * 0.8)) continue;
		taken.add(pick);
		chosen.push(stroke.end);
		const start = t + 90 + random() * 120;
		const duration = 520 + (length / scale) * 520;
		const wobble = random() * 6.283;
		const steps = Math.max(4, Math.round(length));
		for (let step = 0; step <= steps; step += 1) {
			const share = step / steps;
			// The drop runs quick at first and slows as it dries: the time of a place is the inverse of that.
			const moment = 1 - Math.sqrt(1 - share * 0.999);
			const body = 1.5 - 0.5 * share;
			dabs.push({
				t: start + duration * moment,
				x: stroke.end.x + Math.sin(step * 0.42 + wobble) * 0.55,
				y: stroke.end.y + share * length,
				r: body,
				pool: 0,
				spray: 0,
				core: 1,
				index: 0,
			});
		}
		// The bead at the end of the run.
		const endX = stroke.end.x + Math.sin(steps * 0.42 + wobble) * 0.55;
		const endY = stroke.end.y + length;
		for (const [grow, shift] of [
			[1.8, -0.3],
			[2.3, 0.5],
		] as const) {
			dabs.push({t: start + duration, x: endX, y: endY + shift, r: grow, pool: 1, spray: 0, core: 1, index: 0});
		}
	}
}

/** How many dabs are due at a moment (the dabs are in the order of time). */
export function dabsDueAt(tag: GraffitiTag, time: number): number {
	let low = 0;
	let high = tag.dabs.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (tag.dabs[middle]!.t <= time) low = middle + 1;
		else high = middle;
	}
	return low;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The paint                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Raises a cell to a step; paint never gets lighter by a later pass. */
function lay(levels: Uint8Array, cols: number, rows: number, x: number, y: number, level: number) {
	if (x < 0 || y < 0 || x >= cols || y >= rows) return;
	const at = y * cols + x;
	if (levels[at]! < level) levels[at] = level;
}

/**
 * Puts the dabs `from` to `to` (an index range of `tag.dabs`) on the grid of steps: for each, the solid disc of the core, then the grain of
 * the overspray. Grain falls off like a Gaussian from the rim of the core (a cell more likely near the stroke, rarer farther), and a few
 * grains fly a long way. Cells are only raised, never lowered, and the grain of a dab is a function of its place in the sequence, so the order
 * and the pace of the calls do not change the result.
 */
export function sprayDabs(levels: Uint8Array, cols: number, rows: number, tag: GraffitiTag, from: number, to: number, seed: number) {
	for (let index = from; index < to; index += 1) {
		const dab = tag.dabs[index]!;
		const r = dab.r;
		const squared = r * r;
		const lightSquared = (r * dab.core) ** 2;
		const darkSquared = (r * 0.62) ** 2;
		const left = Math.floor(dab.x - r);
		const right = Math.ceil(dab.x + r);
		const top = Math.floor(dab.y - r);
		const bottom = Math.ceil(dab.y + r);
		for (let y = top; y <= bottom; y += 1) {
			for (let x = left; x <= right; x += 1) {
				const dx = x + 0.5 - dab.x;
				const dy = y + 0.5 - dab.y;
				const distance = dx * dx + dy * dy;
				if (distance > squared) continue;
				lay(levels, cols, rows, x, y, dab.pool >= 1 && distance <= darkSquared ? GRAFFITI_DEEP : distance <= lightSquared ? GRAFFITI_HOT : GRAFFITI_BASE);
			}
		}
		// A dab that is smaller than a cell still marks the cell it is in.
		lay(levels, cols, rows, Math.floor(dab.x), Math.floor(dab.y), dab.pool >= 1 ? GRAFFITI_DEEP : GRAFFITI_HOT);
		if (dab.spray <= 0) continue;
		const random = generator(mix(seed, dab.index, 7));
		const sigma = spread(r);
		for (let grain = 0; grain < dab.spray; grain += 1) {
			// The distance of a grain follows the Rayleigh law (a 2D Gaussian), the direction is free.
			const distance = sigma * Math.sqrt(-2 * Math.log(1 - random() * 0.999));
			const angle = random() * Math.PI * 2;
			if (distance < r * 0.92) continue;
			lay(levels, cols, rows, Math.floor(dab.x + Math.cos(angle) * distance), Math.floor(dab.y + Math.sin(angle) * distance), GRAFFITI_BASE);
		}
		// The mist: a few grains far from the stroke.
		const mist = Math.round(dab.spray * 0.12);
		for (let grain = 0; grain < mist; grain += 1) {
			const distance = r * (1.7 + random() * 1.9);
			const angle = random() * Math.PI * 2;
			lay(levels, cols, rows, Math.floor(dab.x + Math.cos(angle) * distance), Math.floor(dab.y + Math.sin(angle) * distance), GRAFFITI_BASE);
		}
	}
}

export type GraffitiColor = readonly [number, number, number];

/** A colour part of the way from one to another. */
export const graffitiMix = (from: GraffitiColor, to: GraffitiColor, amount: number): GraffitiColor => [
	Math.round(from[0] + (to[0] - from[0]) * amount),
	Math.round(from[1] + (to[1] - from[1]) * amount),
	Math.round(from[2] + (to[2] - from[2]) * amount),
];

/** The three steps of the paint from its colour: the body, the lighter middle of a fat stroke, the dark blob. */
export function graffitiTones(spray: GraffitiColor): readonly [GraffitiColor, GraffitiColor, GraffitiColor] {
	return [spray, graffitiMix(spray, [255, 255, 255], 0.2), graffitiMix(spray, [0, 0, 0], 0.28)];
}

/** Writes the steps as opaque cells into RGBA data (empty cells stay clear). */
export function graffitiPaint(data: Uint8ClampedArray, levels: Uint8Array, tones: readonly GraffitiColor[]) {
	for (let at = 0; at < levels.length; at += 1) {
		const level = levels[at]!;
		const out = at * 4;
		if (level === 0) {
			data[out + 3] = 0;
			continue;
		}
		const tone = tones[level - 1]!;
		data[out] = tone[0];
		data[out + 1] = tone[1];
		data[out + 2] = tone[2];
		data[out + 3] = 255;
	}
}

