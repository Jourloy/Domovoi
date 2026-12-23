/**
 * The arithmetic of the `smoke` look of `AtmosphereGlyphField` (00.md section 20.7): letters and digits in a slowly curling smoke, as on the
 * background of the Claude app. Every cell carries one character of `smokeGlyphs` that changes now and then, and its own strength (an alpha
 * level, not a character of a ramp): the smoke is a domain-warped value noise that drifts and curls, so dense clouds, thin wisps and empty
 * gaps move across the field, carried by a wind that turns now and then. A press sends a ring of an uneven shape that runs out from the pointer;
 * the characters it crosses light up in the colour of the touch and keep glowing for a while, and so do the characters a mouse passes over.
 * Pure functions without DOM: the same input (and the same frame before it) gives the same frame.
 */
import {glyphHash, smoothstep, type GlyphRipple} from "./glyph-field";

/** The characters of the smoke: lower case and digits twice as often as capitals, like the code-like noise of the reference. */
export const smokeGlyphs = "abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Alpha levels a frame is drawn in: every level is one pass of `fillText` per row, so 12 keeps the steps invisible and the passes few. */
export const SMOKE_LEVELS = 12;
/** Size in px of the smallest curl of the smoke (the scale of the base noise) and how fast it drifts and curls (noise units per second). */
export const SMOKE_SCALE = 200;
export const SMOKE_DRIFT = 0.045;
/**
 * The wind: it carries the smoke at `SMOKE_WIND_SPEED` px a second and turns every `SMOKE_WIND_PERIOD` seconds, mostly to the other side
 * (a new direction from the hash of the period), easing over the last `SMOKE_WIND_TURN` seconds of a period: it calms down and blows again.
 */
export const SMOKE_WIND_SPEED = 34;
export const SMOKE_WIND_PERIOD = 14;
const SMOKE_WIND_TURN = 4;
/**
 * Characters change where a gust passes: a coarse noise carried by the wind `SMOKE_GUST_PACE` times faster than the smoke, every contour of it a
 * change, so the changes sweep across the field in the direction of the wind. A cell also changes now and then on its own (`CHANGE_MIN` to
 * `CHANGE_MIN + CHANGE_SPAN` times a second).
 */
const SMOKE_GUST_SCALE = 150;
const SMOKE_GUST_PACE = 2.2;
const SMOKE_GUST_STEPS = 6;
const CHANGE_MIN = 0.06;
const CHANGE_SPAN = 0.18;
/** The field appears in `SMOKE_REVEAL` seconds, a cell in `SMOKE_REVEAL_CELL` of them, from the side the wind blows from. */
export const SMOKE_REVEAL = 2.4;
const SMOKE_REVEAL_CELL = 0.9;
/**
 * How strong a cell is, 0 to 1 of the strength of the field: `SMOKE_FLOOR` is the faint texture that covers most of the field between the
 * clouds; the clouds climb to 1. Each character has its own grain (0.72 to 1 of that), so neighbours never form a flat block.
 */
const SMOKE_FLOOR = 0.1;
/** The smoke itself climbs to this share of the strength; the rest is the headroom of the touch, so what it lights stands out even in a dense cloud. */
const SMOKE_BODY = 0.58;
const GRAIN_MIN = 0.72;

/**
 * A ring of the smoke: it runs out fast and slows down (its mean radius nears `SMOKE_RING_REACH` px with the time constant `SMOKE_RING_EASE`), its
 * front is `SMOKE_RING_WIDTH` px to either side and fades to 1/e in `SMOKE_RING_LIFE` s. It is not a circle: its radius differs by up to
 * `SMOKE_RING_UNEVEN` of itself around it, a shape of its own (from where it started) that slowly changes as it runs.
 */
export const SMOKE_RING_REACH = 380;
export const SMOKE_RING_EASE = 0.7;
export const SMOKE_RING_WIDTH = 22;
export const SMOKE_RING_LIFE = 1.2;
export const SMOKE_RING_UNEVEN = 0.3;
/**
 * The glow: the front of a ring and the path of a mouse (`SMOKE_TRAIL_RADIUS` px to either side) leave heat in the cells they pass, 0 to 1, that
 * fades to 1/e in `SMOKE_GLOW_LIFE` s. Heat lifts a cell toward the full strength of the field and paints it in the tint, so the characters keep glowing
 * after the front has passed and go back to the smoke smoothly.
 */
export const SMOKE_GLOW_LIFE = 1.3;
export const SMOKE_TRAIL_RADIUS = 34;
const SMOKE_TRAIL_POWER = 0.8;

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Value noise on a lattice, 0 to 1, smooth (quintic fade). */
function valueNoise(x: number, y: number, seed: number): number {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
	const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
	const a = glyphHash(ix, iy, seed);
	const b = glyphHash(ix + 1, iy, seed);
	const c = glyphHash(ix, iy + 1, seed);
	const d = glyphHash(ix + 1, iy + 1, seed);
	return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Fractal noise of `octaves` (each half the size and half the weight of the one before), about 0 to 1. */
function fbm(x: number, y: number, seed: number, octaves: number): number {
	let sum = 0;
	let weight = 0.5;
	let total = 0;
	for (let octave = 0; octave < octaves; octave++) {
		sum += weight * valueNoise(x, y, seed + octave * 17);
		total += weight;
		weight *= 0.5;
		// A rotation between octaves keeps the lattice from showing.
		const nx = 1.6 * x + 1.2 * y;
		y = -1.2 * x + 1.6 * y + 3.1;
		x = nx + 1.7;
	}
	return sum / total;
}

/**
 * The density of the smoke at a point, 0 to 1: noise warped by noise (the curl of smoke in water), drifting with `time` (seconds).
 * `x` and `y` are px from the corner of the field.
 */
export function smokeDensity(x: number, y: number, time: number, seed = 0): number {
	const t = time * SMOKE_DRIFT;
	// Stretched along the rows: smoke drawn by characters reads as long wisps, not as round blobs.
	const px = x / (SMOKE_SCALE * 1.7);
	const py = y / SMOKE_SCALE;
	const qx = fbm(px + t, py - 0.6 * t, seed * 31 + 1, 3);
	const qy = fbm(px + 5.2 - 0.7 * t, py + 1.3 + 0.4 * t, seed * 31 + 2, 3);
	const v = fbm(px + 2.6 * qx + 0.3 * t, py + 2.6 * qy - 0.2 * t, seed * 31 + 3, 4);
	// Wisps: the fold of the warped noise around its middle is a thin bright filament, the body of the noise a soft cloud around it.
	const wisp = 1 - Math.abs(v - 0.5) * 2;
	const cloud = clamp01((v - 0.5) * 2.4 + 0.5);
	const thin = wisp * wisp * wisp;
	return clamp01(0.7 * thin * thin + 0.55 * cloud * cloud);
}

/**
 * The direction the wind blows at `time` (seconds), a vector of length 1 between the turns and shorter while it turns (the wind calms down and
 * blows again). The smoke moves by its integral times `SMOKE_WIND_SPEED`, which the caller adds up from frame to frame.
 */
export function smokeWind(time: number, seed = 0): {x: number; y: number} {
	const period = Math.floor(time / SMOKE_WIND_PERIOD);
	const into = time - period * SMOKE_WIND_PERIOD;
	const a = windAngle(period, seed);
	const k = smoothstep(SMOKE_WIND_PERIOD - SMOKE_WIND_TURN, SMOKE_WIND_PERIOD, into);
	if (k <= 0) return {x: Math.cos(a), y: Math.sin(a) * 0.6};
	const b = windAngle(period + 1, seed);
	return {x: Math.cos(a) * (1 - k) + Math.cos(b) * k, y: (Math.sin(a) * (1 - k) + Math.sin(b) * k) * 0.6};
}

/** The direction (radians) the wind of period `k` blows in: to the right in even periods and to the left in odd ones, off by up to 37 degrees by the hash of the period. */
function windAngle(k: number, seed: number): number {
	return (k % 2 === 0 ? 0 : Math.PI) + (glyphHash(k, 7, seed + 401) - 0.5) * 1.3;
}

/** The direction of a period's wind as the field sees it: the flattened vertical of `smokeWind` (0.6), folded onto a line (0 to PI), because a stroke has no head. */
function windLine(k: number, seed: number): number {
	const a = windAngle(k, seed);
	const line = Math.atan2(Math.sin(a) * 0.6, Math.cos(a)) % Math.PI;
	return line < 0 ? line + Math.PI : line;
}

/**
 * The line the wind blows along at `time` (seconds), in radians from 0 (along the row) to PI, y down like the canvas. Strokes that follow the wind (`marks="strokes"`)
 * are drawn along it. It turns with the wind: over the last `SMOKE_WIND_TURN` seconds of a period it swings by the shorter way to the line of the next period (the wind
 * itself reverses, but a line does not, so a field of strokes turns by a few degrees where the vector of the wind passes through calm and its direction would flip).
 */
export function smokeWindLine(time: number, seed = 0): number {
	const period = Math.floor(time / SMOKE_WIND_PERIOD);
	const into = time - period * SMOKE_WIND_PERIOD;
	const a = windLine(period, seed);
	const k = smoothstep(SMOKE_WIND_PERIOD - SMOKE_WIND_TURN, SMOKE_WIND_PERIOD, into);
	if (k <= 0) return a;
	const b = windLine(period + 1, seed);
	// The shorter way round a half turn.
	let delta = b - a;
	if (delta > Math.PI / 2) delta -= Math.PI;
	else if (delta < -Math.PI / 2) delta += Math.PI;
	const line = (a + delta * k) % Math.PI;
	return line < 0 ? line + Math.PI : line;
}

/** A segment of the path of the mouse since the frame before, in px of the field. */
export type SmokeTrail = {x0: number; y0: number; x1: number; y1: number};

/** What the pointer does to the smoke now: the rings sent by a press or a tap, the path of a mouse since the frame before. */
export type SmokeTouch = {ripples?: readonly GlyphRipple[]; trail?: readonly SmokeTrail[]};

/**
 * How the field moves besides the touch: `dt` the seconds since the frame before (the glow fades by it), `wind` how far the wind has carried the
 * smoke (px, see `smokeWind`), `reveal` the seconds since the field appeared (it fades in over `SMOKE_REVEAL`; unset, the field is all there).
 */
export type SmokeMotion = {dt?: number; wind?: {x: number; y: number}; reveal?: number};

/**
 * One frame of the smoke, written per cell: `level` 0 (empty) to `SMOKE_LEVELS`, `glyph` an index into the characters, `tint` (0 to 255) how much of
 * the cell is the glow, so a field with a tint paints what the touch lit in that colour and leaves the smoke itself in the ink. `heat` is the glow
 * that carries from frame to frame, `warm` the strongest heat of the frame (the caller keeps painting while it is above zero).
 */
export type SmokeFrame = {level: Uint8Array; glyph: Uint8Array; tint: Uint8Array; heat: Float32Array; warm: number};

/**
 * Everything a frame needs besides the time. `mask` is the placement (0 to 1 per cell, the corners cleared); `share` the quiet zones (1 free,
 * 0 under the copy) and `haze` how much faint smoke remains there (0 to 1, none in a `clear` zone); `hazeLevel` the strength of that faint
 * smoke as a share of the field's strength. `originX` is where the grid starts across (the grid is centred), it starts at the top.
 */
export type SmokeLayout = {
	cols: number;
	rows: number;
	cellW: number;
	cellH: number;
	originX: number;
	seed: number;
	mask: Float32Array;
	share?: Float32Array | null;
	haze?: Float32Array | null;
	hazeLevel?: number;
	glyphs?: string;
	/** Whether two neighbouring columns share one sample of the smoke (default true: a cell of a character is half as wide as it is high). A square cell takes its own. */
	pair?: boolean;
	/** The least grain of a mark, 0 to 1 of its strength (default `GRAIN_MIN`): a mark whose size carries the level (a dot) wants less, so neighbours do not jitter. */
	grain?: number;
};

/** A frame that fits the layout, to be reused from frame to frame (it carries the glow). */
export function smokeFrame(layout: Pick<SmokeLayout, "cols" | "rows">): SmokeFrame {
	const size = layout.cols * layout.rows;
	return {level: new Uint8Array(size), glyph: new Uint8Array(size), tint: new Uint8Array(size), heat: new Float32Array(size), warm: 0};
}

/** The radius of a ring at `age` in the direction (`cos`, `sin`): its mean radius times its own uneven shape. */
export function smokeRingRadius(ring: GlyphRipple, cos: number, sin: number, seed = 0): number {
	const mean = SMOKE_RING_REACH * (1 - Math.exp(-ring.age / SMOKE_RING_EASE));
	const shape = fbm(cos * 1.3 + ring.x * 0.0131, sin * 1.3 + ring.y * 0.0173 + 0.35 * ring.age, seed * 31 + 9, 2);
	return mean * (1 + SMOKE_RING_UNEVEN * (shape * 2 - 1) * 1.6);
}

/** Heat the touch leaves at a point: the front of the rings and the path of the mouse, the strongest of them. */
function deposit(x: number, y: number, rings: readonly GlyphRipple[] | null, trail: readonly SmokeTrail[] | null, seed: number): number {
	let heat = 0;
	if (rings) {
		for (const ring of rings) {
			const power = ring.power * Math.exp(-ring.age / SMOKE_RING_LIFE);
			if (power < 0.02) continue;
			const dx = x - ring.x;
			const dy = y - ring.y;
			const reach = SMOKE_RING_REACH * (1 + 1.6 * SMOKE_RING_UNEVEN) + 3 * SMOKE_RING_WIDTH;
			if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
			const d = Math.sqrt(dx * dx + dy * dy);
			const radius = d > 0.5 ? smokeRingRadius(ring, dx / d, dy / d, seed) : smokeRingRadius(ring, 1, 0, seed);
			const u = (d - radius) / SMOKE_RING_WIDTH;
			if (u > -3 && u < 3) heat = Math.max(heat, power * Math.exp(-u * u));
		}
	}
	if (trail) {
		const r = SMOKE_TRAIL_RADIUS;
		for (const seg of trail) {
			if (x < Math.min(seg.x0, seg.x1) - r || x > Math.max(seg.x0, seg.x1) + r || y < Math.min(seg.y0, seg.y1) - r || y > Math.max(seg.y0, seg.y1) + r) continue;
			const sx = seg.x1 - seg.x0;
			const sy = seg.y1 - seg.y0;
			const len2 = sx * sx + sy * sy;
			const k = len2 > 0 ? clamp01(((x - seg.x0) * sx + (y - seg.y0) * sy) / len2) : 0;
			const d = Math.hypot(x - seg.x0 - sx * k, y - seg.y0 - sy * k);
			if (d < r) heat = Math.max(heat, SMOKE_TRAIL_POWER * (1 - smoothstep(0.3 * r, r, d)));
		}
	}
	return heat;
}

/**
 * Fills `out` with the frame at `time` (seconds; 0 is the still field). The smoke, carried by the wind (`motion.wind`), is sampled every second
 * column (two cells are about a square) and shared by both. The glow of the frame before fades by `motion.dt`, the touch adds to it (the stronger
 * wins), and a cell is the smoke plus its glow. A quiet zone takes the sharp characters away and keeps `haze` of a faint smoke under the copy; the
 * touch never reaches into a zone and never draws where the placement is clear.
 */
export function smokeFill(layout: SmokeLayout, time: number, touch: SmokeTouch | null, out: SmokeFrame, motion: SmokeMotion = {}): SmokeFrame {
	const {cols, rows, cellW, cellH, originX, seed, mask, share, haze} = layout;
	const hazeLevel = clamp01(layout.hazeLevel ?? 0);
	const count = (layout.glyphs ?? smokeGlyphs).length;
	const pair = layout.pair !== false;
	const grainMin = layout.grain ?? GRAIN_MIN;
	const rings = touch?.ripples?.length ? touch.ripples : null;
	const trail = touch?.trail?.length ? touch.trail : null;
	const cool = motion.dt ? Math.exp(-motion.dt / SMOKE_GLOW_LIFE) : 1;
	const wx = motion.wind?.x ?? 0;
	const wy = motion.wind?.y ?? 0;
	// The reveal runs from the side the wind first blows from: `along` is 0 there and 1 at the far side of the field.
	const reveal = motion.reveal;
	const revealing = reveal !== undefined && reveal < SMOKE_REVEAL + 0.1;
	let rx = 0;
	let ry = 0;
	let rFrom = 0;
	let rSpan = 1;
	if (revealing) {
		const w = smokeWind(0, seed);
		const len = Math.hypot(w.x, w.y) || 1;
		rx = w.x / len;
		ry = w.y / len;
		const width = originX * 2 + cols * cellW;
		const height = rows * cellH;
		const ends = [0, width * rx, height * ry, width * rx + height * ry];
		rFrom = Math.min(...ends);
		rSpan = Math.max(1, Math.max(...ends) - rFrom);
	}
	let warm = 0;
	for (let row = 0; row < rows; row++) {
		const cy = (row + 0.5) * cellH;
		let density = 0;
		for (let col = 0; col < cols; col++) {
			const i = row * cols + col;
			const m = mask[i]!;
			if (m <= 0.002) {
				out.level[i] = 0;
				out.tint[i] = 0;
				out.heat[i] = 0;
				continue;
			}
			const cx = originX + (col + 0.5) * cellW;
			const fade = share ? share[i]! : 1;
			// The smoke is shared by two neighbouring cells.
			if (!pair || col % 2 === 0) density = smokeDensity(cx - wx, cy - wy, time, seed);
			let heat = out.heat[i]! * cool;
			if ((rings || trail) && fade > 0.001) heat = Math.max(heat, deposit(cx, cy, rings, trail, seed) * fade);
			if (heat < 0.003) heat = 0;
			out.heat[i] = heat;
			if (heat > warm) warm = heat;
			const body = SMOKE_BODY * (SMOKE_FLOOR * smoothstep(0.1, 0.35, density) + (1 - SMOKE_FLOOR) * Math.pow(smoothstep(0.3, 1, density), 1.6));
			const value = body + (1 - body) * heat;
			// The colour follows the glow: fully the tint while a cell burns, back to the ink as it cools.
			out.tint[i] = heat > 0 ? Math.round(255 * clamp01(1.8 * heat)) : 0;
			// The character and its grain change together: where a gust carried by the wind crosses a contour, and now and then on their own.
			const own = glyphHash(col, row, seed + 101);
			const gust = fbm((cx - SMOKE_GUST_PACE * wx) / SMOKE_GUST_SCALE, (cy - SMOKE_GUST_PACE * wy) / SMOKE_GUST_SCALE, seed * 31 + 5, 2);
			const step = Math.floor(gust * SMOKE_GUST_STEPS + time * (CHANGE_MIN + CHANGE_SPAN * own) + own * 13);
			const pick = glyphHash(col + step * 7919, row, seed + 211);
			const grain = grainMin + (1 - grainMin) * glyphHash(col, row + step * 104729, seed + 307);
			out.glyph[i] = Math.floor(pick * count) % count;
			let strength = clamp01(value) * grain * m;
			if (revealing) {
				const along = (cx * rx + cy * ry - rFrom) / rSpan;
				const start = (SMOKE_REVEAL - SMOKE_REVEAL_CELL) * (0.8 * along + 0.2 * own);
				strength *= smoothstep(start, start + SMOKE_REVEAL_CELL, reveal);
			}
			// A quiet zone: the sharp smoke goes, a faint one (never above the haze level) stays.
			if (share) strength = strength * fade + Math.min(strength, hazeLevel) * (haze ? haze[i]! : 0);
			// Rounded down where a zone reaches, so the faint smoke never steps above the haze level the contrast of the copy is measured with.
			out.level[i] = (share && fade < 0.999 ? Math.floor : Math.round)(clamp01(strength) * SMOKE_LEVELS);
		}
	}
	out.warm = warm;
	return out;
}
