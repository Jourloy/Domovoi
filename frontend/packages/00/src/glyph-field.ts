/**
 * The arithmetic of `AtmosphereGlyphField` (00.md section 20.7): a grid of intensities from 0 to 1, a placement mask and the
 * ramp of characters that turns both into text. Pure functions without DOM, so the field is deterministic (the same input
 * gives the same text: no `Math.random`) and a test can call them. The file has no "use client".
 */

/** Characters from empty to dense. Index 0 is a space, the last index is the densest mark. */
export const glyphRamp = " .·:-=+*#%@";

/**
 * `full` (recommended for a hero and a closing call): the field covers the whole panel and fades only in the last few percent of
 * its edges; the copy that stands on it is kept readable by quiet zones (`data-a00-glyph-quiet`), not by leaving room. `sides`: the
 * centre stays clear, a mass on both edges; `start` and `end`: one mass on the inline-start or inline-end half (a hero with the
 * copy on the other side); `bottom`: a vertical fade growing toward the lower edge.
 */
export type GlyphPlacement = "sides" | "start" | "end" | "full" | "bottom";

/** The placements that keep a part of the width clear for copy: they are hidden when the container is too narrow for that. */
export const copyPlacements: readonly GlyphPlacement[] = ["sides", "start", "end"];

/** Corners of the box where the marks of the parent sit: top-left, top-right, bottom-left, bottom-right. */
export type GlyphCorners = {tl: boolean; tr: boolean; bl: boolean; br: boolean};
export const noCorners: GlyphCorners = {tl: false, tr: false, bl: false, br: false};
export const allCorners: GlyphCorners = {tl: true, tr: true, bl: true, br: true};

const TAU = Math.PI * 2;
const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
/** Hermite step: 0 below `from`, 1 above `to`, smooth between. */
export const smoothstep = (from: number, to: number, value: number) => {
	const t = clamp01((value - from) / (to - from));
	return t * t * (3 - 2 * t);
};

/** A deterministic hash of a cell and a seed, 0 to 1. Gives the field its grain without randomness. */
export function glyphHash(col: number, row: number, seed = 0): number {
	let h = (Math.imul(col + 1, 374761393) + Math.imul(row + 1, 668265263) + Math.imul(seed + 1, 2147483647)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/**
 * How much of the wave covers the whole box instead of massing at its two edges (`spread`, 0 to 1): 0 is the original look (hills that
 * rise at the left and the right edge and leave the middle low), 1 is a landscape across the whole width: the ridge stays high everywhere
 * and there is a faint ambient texture of dots above it, so the field covers the panel and the copy lies on a calm, even surface.
 */
function hillHeight(hills: number, edge: number, spread: number): number {
	const envelope = 0.46 + 0.7 * edge;
	return clamp01(hills * (envelope + spread * (0.98 - envelope)) + spread * 0.2);
}

/** The ambient dots above the ridge (only with `spread`): rows of faint marks that the wave then lifts and lowers; `ripple` is 0 to 1. */
const AMBIENT_LEVEL = 0.1;

/**
 * The procedural source `wave`: hills made of a sum of three sines, massing at the left and at the right edge. Inside a hill
 * the density grows with depth and carries a slow ripple, so the ramp shows all its characters; the edge thins out into the
 * light end of the ramp. `phase` (in turns, 0 to 1) drifts the sines for the animation; `seed` makes a second field differ.
 * `spread` (0 to 1, default 0) widens the hills over the whole box and adds an ambient texture above them (see `hillHeight`).
 * Writes into `out` when it is given (and long enough), so an animation does not allocate on every frame.
 */
export function waveGrid(cols: number, rows: number, seed = 0, phase = 0, out?: Float32Array, spread = 0): Float32Array {
	const grid = out && out.length >= cols * rows ? out : new Float32Array(cols * rows);
	const s = seed * 1.7;
	// Hills are evaluated per group of columns, so the edge climbs in steps like the bars of a chart.
	const group = 2;
	const height = new Float32Array(cols);
	for (let col = 0; col < cols; col++) {
		const u = (Math.floor(col / group) * group + group / 2) / cols;
		const edge = Math.pow(Math.abs(2 * u - 1), 0.85);
		const hills =
			0.5 +
			0.3 * Math.sin(TAU * (1.15 * u + 0.08 + s * 0.13 + phase)) +
			0.17 * Math.sin(TAU * (2.7 * u + 0.42 + s * 0.29 - phase * 1.7)) +
			0.08 * Math.sin(TAU * (6.3 * u + 0.9 + s * 0.11 + phase * 2.3));
		height[col] = hillHeight(hills, edge, spread);
	}
	for (let row = 0; row < rows; row++) {
		const v = (row + 0.5) / rows;
		for (let col = 0; col < cols; col++) {
			const u = (col + 0.5) / cols;
			const depth = v - (1 - height[col]!);
			const inside = smoothstep(0, 0.22, depth);
			const body = 0.55 + 0.45 * smoothstep(0, 0.5, depth);
			const ripple =
				0.5 +
				0.5 * Math.sin(TAU * (u * 9 + v * 2.2 + s * 0.2 + phase * 2)) *
					(0.5 + 0.5 * Math.sin(TAU * (v * 5.5 - u * 3.1 - phase)));
			const texture = 0.6 + 0.4 * ripple;
			const grain = (glyphHash(col, row, seed) - 0.5) * 0.14;
			let value = inside * body * texture + (inside > 0.02 ? grain * inside : 0);
			if (spread > 0) value += spread * AMBIENT_LEVEL * (0.35 + 0.65 * ripple) * (1 - inside);
			grid[row * cols + col] = clamp01(value);
		}
	}
	return grid;
}

/**
 * The share of the width that stays clear of glyphs in `sides` at a container width in px: 46% from 900 px up, wider on a
 * narrow container, where the text of the section runs almost edge to edge.
 */
export function sidesClearShare(widthPx: number): number {
	const narrow = clamp01((900 - widthPx) / (900 - 375));
	return 0.46 + 0.22 * narrow;
}

/**
 * The share of the width that stays clear in `start` and `end`: the far half (52%) from 900 px up, more on a narrow container,
 * where the copy takes most of the width.
 */
export function sideClearShare(widthPx: number): number {
	const narrow = clamp01((900 - widthPx) / (900 - 375));
	return 0.52 + 0.18 * narrow;
}

/** The share of the width and of the height over which `full` fades in from each edge: the field covers the panel, only the last few percent are soft. */
export const FULL_FADE_X = 0.03;
export const FULL_FADE_Y = 0.06;

/**
 * Where the field may show: `sides` clears the centre with a smooth horizontal mask, `start` and `end` clear the far side of
 * the box (`rtl` swaps them: inline-start is the right edge in a right-to-left box), `bottom` fades in vertically from the
 * top of the lower two thirds, `full` covers the whole box and fades only in the last 3% of the width and 6% of the height at each
 * edge. Returns a multiplier from 0 to 1 per cell.
 */
export function placementMask(
	placement: GlyphPlacement,
	cols: number,
	rows: number,
	widthPx: number,
	rtl = false
): Float32Array {
	const mask = new Float32Array(cols * rows);
	const clear = sidesClearShare(widthPx) / 2;
	const farClear = sideClearShare(widthPx);
	// `end` keeps the mass on the right in a left-to-right box; `start` on the left. Right-to-left swaps them.
	const massOnRight = (placement === "end") !== rtl;
	for (let row = 0; row < rows; row++) {
		const v = (row + 0.5) / rows;
		for (let col = 0; col < cols; col++) {
			const u = (col + 0.5) / cols;
			let m: number;
			if (placement === "sides") m = smoothstep(clear, clear + 0.16, Math.abs(u - 0.5));
			else if (placement === "start" || placement === "end")
				m = smoothstep(farClear, farClear + 0.16, massOnRight ? u : 1 - u);
			else if (placement === "bottom") m = smoothstep(0.3, 0.95, v) * smoothstep(0, 0.06, Math.min(u, 1 - u));
			else m = smoothstep(0, FULL_FADE_X, Math.min(u, 1 - u)) * smoothstep(0, FULL_FADE_Y, Math.min(v, 1 - v));
			mask[row * cols + col] = m;
		}
	}
	return mask;
}

/** Width in px of the soft edge around a cleared corner. */
export const CORNER_FADE = 16;

/**
 * Clears the corners of the box in `mask` (in place), so the marks of the parent (`AtmosphereMarks`, which sit 12 to 16 px
 * from the corner and reach about 28 px) never lie on characters. A cell is cleared when it is closer than `radius` px to a
 * flagged corner on both axes, and the edge of the clear square fades over `CORNER_FADE` px. Cell sizes and the box are in px.
 */
export function clearCorners(
	mask: Float32Array,
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	corners: GlyphCorners,
	radius: number
): Float32Array {
	if (!(radius > 0) || (!corners.tl && !corners.tr && !corners.bl && !corners.br)) return mask;
	const width = cols * cellW;
	const height = rows * cellH;
	for (let row = 0; row < rows; row++) {
		const y = (row + 0.5) * cellH;
		const top = y;
		const bottom = height - y;
		if (top >= radius + CORNER_FADE && bottom >= radius + CORNER_FADE) continue;
		for (let col = 0; col < cols; col++) {
			const x = (col + 0.5) * cellW;
			const left = x;
			const right = width - x;
			let factor = 1;
			for (const [flag, dx, dy] of [
				[corners.tl, left, top],
				[corners.tr, right, top],
				[corners.bl, left, bottom],
				[corners.br, right, bottom],
			] as const) {
				if (!flag) continue;
				// Zero inside the square of `radius`, back to 1 once either distance is `CORNER_FADE` beyond it.
				factor = Math.min(factor, Math.max(smoothstep(radius, radius + CORNER_FADE, dx), smoothstep(radius, radius + CORNER_FADE, dy)));
			}
			mask[row * cols + col]! *= factor;
		}
	}
	return mask;
}

// ---------------------------------------------------------------------------------------------------------------------
// Quiet zones: the copy that stands on the field (00.md section 20.7)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The field covers the whole panel and the copy stands on it. Where an element is marked quiet (`data-a00-glyph-quiet`) the sharp
 * characters give way (they thin out by cell down to nothing under the copy, so no character ever breaks a letter) and a soft haze
 * takes their place: the same characters of the same field, softened and faint, so the wave still passes through there. The zone is the text of the element
 * grown by `GLYPH_QUIET_PAD` px, and outside it the characters climb back to full over `GLYPH_QUIET_FEATHER` px (a smooth step, no edge).
 */
export const GLYPH_QUIET_PAD = 12;
export const GLYPH_QUIET_FEATHER = 96;
/**
 * The haze behind quiet copy (a bitmap, not a filter over text): the SAME characters the field draws there (the density the text functions hand out
 * before the zones thin it, turned into the ramp's characters by the same rule as the sharp layer), drawn on a small bitmap and stretched once per
 * picture onto the canvas the page shows (which has the device's own resolution), and the stretch softens them: a light blur of about `GLYPH_HAZE_BLUR` px, glyph shapes still faintly there, and the wave
 * passes through them because the characters change with it. No average of the field and no curve: nothing but the field itself, quieter.
 * `GLYPH_HAZE_BLUR` is the size in CSS px of one texel of that bitmap (1 would be sharp, 1.5 is the default, 2 is half resolution; between
 * `GLYPH_HAZE_BLUR_MIN` and `GLYPH_HAZE_BLUR_MAX`), `GLYPH_HAZE_SHAPE_TEXEL` the texel of the (smooth) shape of the zones that multiplies it.
 * The bitmap is rewritten every `GLYPH_HAZE_PERIOD` ms at most while the field flows (the sharp layer keeps its own 22 Hz), once per picture of a still field.
 * `GLYPH_HAZE_ALPHA` is the opacity of ink of a haze character before it is softened (absolute, like the share below; after the softening the strongest pixel is 0.92 to 0.98
 * of it) and `GLYPH_HAZE_MAX` its ceiling, paper first and the ink panel after it. Nothing is ever stronger than the strength, so the contrast of the muted text
 * on top has an exact bound (the whole canvas filled with the strength). See the CSS for the per-surface properties (`--glyph-haze-default`, `--glyph-haze-limit`,
 * `--glyph-haze-blur`; a product asks for another strength with `--glyph-haze-opacity`, up to the ceiling).
 */
export const GLYPH_HAZE_BLUR = 1.5;
export const GLYPH_HAZE_BLUR_MIN = 1;
export const GLYPH_HAZE_BLUR_MAX = 4;
export const GLYPH_HAZE_SHAPE_TEXEL = 4;
export const GLYPH_HAZE_PERIOD = 250;
export const GLYPH_HAZE_ALPHA = 0.06;
export const GLYPH_HAZE_MAX = 0.09;
export const GLYPH_HAZE_ALPHA_INK = 0.08;
export const GLYPH_HAZE_MAX_INK = 0.12;

/** A quiet zone in px from the top-left corner of the field: the box of the element; `level` replaces the default share (0 is clear). */
export type GlyphQuietRect = {left: number; top: number; width: number; height: number; level?: number};

/**
 * The share of the field's strength that the haze has at its strongest pixel, from the opacity of the field and the ink wanted behind the copy:
 * `alpha / opacity` capped at 1 (a field that is already as faint as the haze is not made fainter), with `alpha` capped at `limit`.
 */
export function glyphQuietLevel(opacity: number, alpha: number = GLYPH_HAZE_ALPHA, limit: number = GLYPH_HAZE_MAX): number {
	if (!(opacity > 0)) return 1;
	return clamp01(Math.min(Math.max(alpha, 0), limit) / opacity);
}

/**
 * The share of the strength at a point (px from the corner of the field), 0 to 1: the lowest over the zones, each a smooth step from its
 * level (inside the grown box) to 1 (`GLYPH_QUIET_FEATHER` px beyond it). 1 where no zone reaches.
 */
export function glyphQuietShare(x: number, y: number, rects: readonly GlyphQuietRect[], level: number): number {
	let share = 1;
	const reach = GLYPH_QUIET_PAD + GLYPH_QUIET_FEATHER;
	for (const rect of rects) {
		const dx = Math.max(rect.left - x, 0, x - (rect.left + rect.width));
		const dy = Math.max(rect.top - y, 0, y - (rect.top + rect.height));
		if (dx >= reach || dy >= reach) continue;
		const d = Math.hypot(dx, dy) - GLYPH_QUIET_PAD;
		if (d >= GLYPH_QUIET_FEATHER) continue;
		const at = rect.level ?? level;
		const here = at + (1 - at) * smoothstep(0, GLYPH_QUIET_FEATHER, d);
		if (here < share) share = here;
	}
	return share;
}

/**
 * The share of the strength that the haze has at a point: `haze` (1 for the shape of the bitmap, the strength itself is the opacity of the
 * canvas) inside a zone, a smooth step down to 0 over the feather (the other half of the crossfade with the sharp characters, which
 * `glyphQuietShare` with level 0 takes away), 0 where no zone reaches. The strongest zone wins; a clear zone (level 0: a card, a form) has no haze either, and takes the
 * haze of the zones around it away by its own depth; a zone that keeps a level of its own keeps `1 - level` of the haze.
 */
export function glyphQuietHaze(x: number, y: number, rects: readonly GlyphQuietRect[], haze: number): number {
	let strongest = 0;
	let clear = 0;
	const reach = GLYPH_QUIET_PAD + GLYPH_QUIET_FEATHER;
	for (const rect of rects) {
		const dx = Math.max(rect.left - x, 0, x - (rect.left + rect.width));
		const dy = Math.max(rect.top - y, 0, y - (rect.top + rect.height));
		if (dx >= reach || dy >= reach) continue;
		const d = Math.hypot(dx, dy) - GLYPH_QUIET_PAD;
		if (d >= GLYPH_QUIET_FEATHER) continue;
		const depth = 1 - smoothstep(0, GLYPH_QUIET_FEATHER, d);
		if (rect.level === 0) {
			if (depth > clear) clear = depth;
			continue;
		}
		const here = depth * haze * (1 - (rect.level ?? 0));
		if (here > strongest) strongest = here;
	}
	return strongest * (1 - clear);
}

/**
 * The share per cell (1 where free, down to the level inside a zone). `originX` and `originY` are where the grid starts in px from the
 * corner of the field (the grid is centred across, and starts at the top). The text of the field is multiplied by it (the characters thin out by
 * cell under the copy), and so are the lens and the ripples, so the pointer does not light the field up behind the copy.
 */
export function glyphQuietCells(
	cols: number,
	rows: number,
	cellW: number,
	cellH: number,
	rects: readonly GlyphQuietRect[],
	level: number,
	originX = 0,
	originY = 0
): Float32Array {
	const cells = new Float32Array(cols * rows).fill(1);
	if (!rects.length) return cells;
	for (let row = 0; row < rows; row++) {
		const y = originY + (row + 0.5) * cellH;
		for (let col = 0; col < cols; col++) cells[row * cols + col] = glyphQuietShare(originX + (col + 0.5) * cellW, y, rects, level);
	}
	return cells;
}

/**
 * What the text functions take from the quiet zones: `share` (per cell, from `glyphQuietCells`) multiplies the strength of a cell after the wave,
 * the breath and the touch have worked on it, so the characters thin out by cell and vanish under the copy; `density` receives that strength
 * (0 to 1) before the share, which is what the haze behind the copy is made of. Either is optional.
 */
export type GlyphZones = {share?: Float32Array | null; density?: Float32Array | null};

/** Applies the zones to the strength of cell `i`: hands the density out and returns the strength the character is drawn by. */
function zoned(value: number, i: number, zones: GlyphZones | null | undefined): number {
	if (!zones) return value;
	if (zones.density) zones.density[i] = clamp01(value);
	return zones.share ? value * zones.share[i]! : value;
}

/**
 * The characters of the haze for one row: the cells `from` (inclusive) to `to` (exclusive) of row `row` of a density grid, each the character of the ramp
 * that the sharp layer would draw for that strength (the same rule as `glyphText`), as one string. A blank cell is a space.
 */
export function glyphHazeLine(density: Float32Array, cols: number, row: number, from: number, to: number, ramp: readonly string[] | string = glyphRamp): string {
	const characters = typeof ramp === "string" ? Array.from(ramp) : ramp;
	const last = characters.length - 1;
	if (last < 1) return "";
	const start = Math.max(0, Math.floor(from));
	const end = Math.min(cols, Math.ceil(to));
	let line = "";
	for (let col = start; col < end; col++) line += characters[Math.min(last, Math.max(0, Math.round(clamp01(density[row * cols + col]!) * last)))];
	return line;
}

/**
 * The text of the field: `cols` characters per line, `rows` lines joined by newlines, every cell an index of the ramp by
 * `grid * mask`. With a `phase` (turns) the intensity breathes along a slow diagonal band: the drift of `animate`. `zones` (`GlyphZones`) thins the cells under
 * quiet copy (`share`) and hands out the strength before it does (`density`).
 */
export function glyphText(
	grid: Float32Array,
	mask: Float32Array,
	cols: number,
	rows: number,
	ramp: string = glyphRamp,
	phase?: number,
	zones?: GlyphZones | null
): string {
	const characters = Array.from(ramp);
	const last = characters.length - 1;
	if (last < 1) return "";
	const lines: string[] = [];
	for (let row = 0; row < rows; row++) {
		let line = "";
		for (let col = 0; col < cols; col++) {
			const i = row * cols + col;
			let value = grid[i]! * mask[i]!;
			if (phase !== undefined && value > 0) {
				value *= 1 + 0.2 * Math.sin(TAU * ((col / cols) * 1.4 + (row / rows) * 0.6 - phase * 3));
			}
			value = zoned(value, i, zones);
			line += characters[Math.min(last, Math.max(0, Math.round(clamp01(value) * last)))];
		}
		lines.push(line);
	}
	return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------------------------------
// The loop of the field (00.md section 20.11)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Seconds one hill takes to cross a whole width: the three sines of the wave drift in one direction at slightly different speeds,
 * so the hills flow toward the end of the box and slowly change their shape, like the fields of a terminal landscape. Fast enough
 * that the ridge visibly moves within a few seconds, slow enough to stay calm.
 */
const FLOW_SECONDS = [46, 33, 25] as const;
/** Seconds of one swell of the ridge line (a wave that runs along the hills and lifts and lowers their edge). */
const SWELL_SECONDS = 9.5;
/** The height of the swell: a share of the height of the box. */
const SWELL_HEIGHT = 0.09;
/** Seconds of one breath of the intensity along the slow diagonal. */
const BREATH_SECONDS = 9;
/** Seconds of one sweep of the scan band (and a pause: the band travels 1.5 widths). */
const SCAN_SECONDS = 7;
/** The height over the width of one character cell (7.2 by 14 px at the default size): crests are round in pixels, not in cells. */
export const GLYPH_CELL_RATIO = 14 / 7.2;

/**
 * The crests of the travelling wave: two systems of straight crests that run across the field at different angles, speeds and
 * wavelengths, so they cross and the picture never repeats in one beat. `lambda` is the distance between two crests in columns,
 * `seconds` the time one crest takes to move one wavelength, `angle` the direction of travel in radians from the line of the text
 * (down is positive), `weight` the share of the system in the sum. The first one is the main one: a crest every 46 columns (330 px)
 * and every 8.4 seconds, so at any point the characters rise and fall to a beat of about eight seconds, and the crests slide across
 * the field at about 40 px a second.
 */
export const glyphCrests = [
	{lambda: 46, seconds: 8.4, angle: -0.3, weight: 0.62},
	{lambda: 27, seconds: 12.5, angle: 0.62, weight: 0.38},
] as const;
/** How much of the intensity the wave takes: a crest lifts a cell by this share, a trough lowers it by the same. 0.36 is about three and a half steps of an 11-step ramp. */
export const GLYPH_WAVE_AMPLITUDE = 0.36;
/** Twinkle: cells whose hash is above this twinkle at all (a seventh of them), each for this share of its turn (`GLYPH_TWINKLE_SHARE`). */
export const GLYPH_TWINKLE_FROM = 0.86;
export const GLYPH_TWINKLE_SHARE = 0.03;
/** Seconds the wave takes to come in after the loop starts: frame zero is the still field, then the crests rise. */
const WAVE_RISE_SECONDS = 1.6;

/**
 * The wave source in motion: the same hills as `waveGrid`, but they flow horizontally in time and their ridge swells. `time` is in
 * seconds; at 0 the result is exactly `waveGrid(cols, rows, seed)`, so a static field and the first frame of a loop are the same
 * picture. The envelope that masses the hills at the edges stays where it is, the sines slide under it. `spread` is the one of
 * `waveGrid`. Writes into `out` when it is long enough, so a loop does not allocate on every frame.
 */
export function waveFlowGrid(cols: number, rows: number, seed = 0, time = 0, out?: Float32Array, spread = 0): Float32Array {
	const grid = out && out.length >= cols * rows ? out : new Float32Array(cols * rows);
	const s = seed * 1.7;
	const [f1, f2, f3] = FLOW_SECONDS;
	const group = 2;
	const height = new Float32Array(cols);
	// The swell is zero at time 0 (a sine of the time), so frame zero is the still wave.
	const swellTime = TAU * (time / SWELL_SECONDS);
	for (let col = 0; col < cols; col++) {
		const u = (Math.floor(col / group) * group + group / 2) / cols;
		const edge = Math.pow(Math.abs(2 * u - 1), 0.85);
		const hills =
			0.5 +
			0.3 * Math.sin(TAU * (1.15 * (u - time / f1) + 0.08 + s * 0.13)) +
			0.17 * Math.sin(TAU * (2.7 * (u - time / f2) + 0.42 + s * 0.29)) +
			0.08 * Math.sin(TAU * (6.3 * (u - time / f3) + 0.9 + s * 0.11));
		const swell = SWELL_HEIGHT * (Math.sin(TAU * (2.4 * u + s * 0.17) - swellTime) - Math.sin(TAU * (2.4 * u + s * 0.17)));
		height[col] = hillHeight(hills + swell, edge, spread);
	}
	const rippleA = time / 11;
	const rippleB = time / 16;
	for (let row = 0; row < rows; row++) {
		const v = (row + 0.5) / rows;
		for (let col = 0; col < cols; col++) {
			const u = (col + 0.5) / cols;
			const depth = v - (1 - height[col]!);
			const inside = smoothstep(0, 0.22, depth);
			const body = 0.55 + 0.45 * smoothstep(0, 0.5, depth);
			const ripple =
				0.5 +
				0.5 * Math.sin(TAU * (u * 9 + v * 2.2 + s * 0.2 - rippleA)) * (0.5 + 0.5 * Math.sin(TAU * (v * 5.5 - u * 3.1 - rippleB)));
			const texture = 0.6 + 0.4 * ripple;
			const grain = (glyphHash(col, row, seed) - 0.5) * 0.14;
			let value = inside * body * texture + (inside > 0.02 ? grain * inside : 0);
			if (spread > 0) value += spread * AMBIENT_LEVEL * (0.35 + 0.65 * ripple) * (1 - inside);
			grid[row * cols + col] = clamp01(value);
		}
	}
	return grid;
}

// ---------------------------------------------------------------------------------------------------------------------
// The touch of the field: the lens under the pointer and the ripples (00.md section 20.11)
// ---------------------------------------------------------------------------------------------------------------------

/** The reach of the lens in px: inside it the characters under the pointer densify and brighten, falling off smoothly to the edge. */
export const GLYPH_LENS_RADIUS = 180;
/** How much the lens lifts a cell at its centre (the gain of the intensity): a dense cell goes to the top of the ramp, an empty one inside the placement to the middle. */
const LENS_GAIN = 0.4;
/** Speed of a ripple in px per second, the half width of its crest in px and the time in which its power falls to 1/e. */
export const GLYPH_RIPPLE_SPEED = 360;
export const GLYPH_RIPPLE_WIDTH = 46;
export const GLYPH_RIPPLE_LIFE = 1.15;
/** A ripple that is older than this is gone (its power is under 8% by then). */
export const GLYPH_RIPPLE_MAX_AGE = 2.9;
/** The ripples the field keeps at once: a fast mouse makes a few rings, never a storm. */
export const GLYPH_RIPPLE_LIMIT = 5;

/** The lens: where the pointer is on the field in px from its top-left corner, and how strongly it is felt, 0 to 1. */
export type GlyphLens = {x: number; y: number; strength: number};
/** One ripple: where it started on the field in px, its age in seconds, its power from 0 to 1. */
export type GlyphRipple = {x: number; y: number; age: number; power: number};
/**
 * What the pointer does to the field: both parts are optional; `cellW` and `cellH` map a cell to px. `quiet` is the share per cell of
 * `glyphQuietCells`: the lens and the ripples are multiplied by it (the cursor fades out behind the copy).
 */
export type GlyphTouch = {cellW: number; cellH: number; lens?: GlyphLens | null; ripples?: readonly GlyphRipple[]; quiet?: Float32Array | null};

/** The wavelet of a ripple: a crest in the middle and a shallow trough on either side, `x` is the distance from the ring in widths. */
const wavelet = (x: number) => (1 - 2 * x * x) * Math.exp(-x * x);

/** What the touch gives to one cell: `lens` is the lift of the lens (0 to `LENS_GAIN`), `ring` the lift of the ripples (about -0.3 to 0.6). */
export type GlyphTouchLift = {lens: number; ring: number};

/**
 * The lift the touch gives to one cell. `lens` is positive under the pointer; `ring` is positive on the crest of a ripple and a
 * little negative in its troughs. Both are zero when the pointer is nowhere near. `cx` and `cy` are the centre of the cell in px
 * from the field's corner. Writes into `out` (so a frame does not allocate one object per cell) and returns it.
 */
export function glyphTouchLift(touch: GlyphTouch, cx: number, cy: number, out: GlyphTouchLift = {lens: 0, ring: 0}): GlyphTouchLift {
	out.lens = 0;
	out.ring = 0;
	const lens = touch.lens;
	if (lens && lens.strength > 0.001) {
		const dx = cx - lens.x;
		const dy = cy - lens.y;
		const d2 = dx * dx + dy * dy;
		if (d2 < GLYPH_LENS_RADIUS * GLYPH_LENS_RADIUS) {
			const f = 1 - smoothstep(0, GLYPH_LENS_RADIUS, Math.sqrt(d2));
			out.lens = LENS_GAIN * f * f * lens.strength;
		}
	}
	const ripples = touch.ripples;
	if (ripples) {
		for (const ripple of ripples) {
			const radius = GLYPH_RIPPLE_SPEED * ripple.age;
			const dx = cx - ripple.x;
			const dy = cy - ripple.y;
			// Most cells are far from the ring: a box test is cheaper than the root.
			const reach = radius + 2.6 * GLYPH_RIPPLE_WIDTH;
			if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
			const d = Math.sqrt(dx * dx + dy * dy);
			const x = (d - radius) / GLYPH_RIPPLE_WIDTH;
			if (x < -2.6 || x > 2.6) continue;
			out.ring += 0.62 * ripple.power * Math.exp(-ripple.age / GLYPH_RIPPLE_LIFE) * wavelet(x);
		}
	}
	return out;
}

/** Does the touch have anything to draw (a lens that is felt or a ripple that is alive)? */
export function glyphTouchActive(touch: GlyphTouch | null | undefined): boolean {
	if (!touch) return false;
	return Boolean((touch.lens && touch.lens.strength > 0.001) || touch.ripples?.length);
}

/**
 * Lifts the intensity of a cell by the touch (`lift` from `glyphTouchLift`). Under the lens a cell that has content gets denser by a
 * share of its own value and a floor, and a cell that has none (but is inside the placement, `mask` over 0) lights up toward the
 * middle of the ramp; a ripple only works on what is there: its crest makes the characters it crosses denser, its trough thins
 * them, it never draws on an empty cell, so a ring is a wave that runs through the mass and not a dotted line over the empty sky.
 * A cell the placement clears (`mask` 0) stays empty: the touch never puts a character behind the copy; a quiet zone fades it out (`fade`, the share of the cell).
 */
function touched(value: number, mask: number, lift: GlyphTouchLift, fade = 1): number {
	if (mask <= 0.0001 || fade <= 0.0001) return value;
	let next = value;
	const ring = lift.ring * fade;
	const lens = lift.lens * fade;
	if (ring !== 0) next *= 1 + (ring > 0 ? 1.1 : 0.8) * ring;
	if (lens > 0) next = next * (1 + 0.95 * lens) + 0.42 * lens * mask * (1 - next);
	return next;
}

/**
 * The text of one frame of the loop. Like `glyphText`, every cell is an index of the ramp by `grid * mask`, and on top of that:
 * the travelling wave (crests that run across the field: `glyphCrests`, `GLYPH_WAVE_AMPLITUDE`), a slow breath of the intensity along
 * a diagonal (about 9 s), a rare twinkle (a cell steps to a neighbour character of the ramp for a fraction of a second; about four in a
 * thousand at any moment, chosen by the hash of the cell, never by chance: the texture is the wave, not the sparkle), with `scan` a soft band that sweeps across the field (for a
 * text, an image or a path: the dense parts dip while it passes, the thin edges brighten) and, with `touch`, the lens and the
 * ripples of the pointer. The wave rises from nothing over the first 1.6 s, so at `time` 0 the wave, the breath and the band are
 * neutral and the first frame is `glyphText(grid, mask, cols, rows, ramp)` up to a handful of twinkling cells. Deterministic: the
 * same arguments give the same text. `zones` is applied last, after the wave, the breath, the twinkle and the touch: `share` multiplies the strength of a cell (the characters
 * under quiet copy thin out down the ramp and vanish), `density` receives the strength before that, which is what the haze behind the copy is drawn from.
 */
export function glyphFlowText(
	grid: Float32Array,
	mask: Float32Array,
	cols: number,
	rows: number,
	ramp: readonly string[] | string = glyphRamp,
	time = 0,
	seed = 0,
	scan = false,
	touch?: GlyphTouch | null,
	zones?: GlyphZones | null
): string {
	const characters = typeof ramp === "string" ? Array.from(ramp) : ramp;
	const last = characters.length - 1;
	if (last < 1) return "";
	const lines: string[] = new Array(rows);
	const scanCenter = ((time / SCAN_SECONDS) % 1.5) - 0.25;
	const breath = time / BREATH_SECONDS;
	const twinkleShift = 1.1 / last;
	const rise = smoothstep(0, WAVE_RISE_SECONDS, time) * GLYPH_WAVE_AMPLITUDE;
	// The crests are straight lines, so the sine of (column part + row part) is split by the angle addition: two tables, no
	// trigonometry in the loop over the cells.
	const colSin = new Float32Array(cols * glyphCrests.length);
	const colCos = new Float32Array(cols * glyphCrests.length);
	const rowSin = new Float32Array(rows * glyphCrests.length);
	const rowCos = new Float32Array(rows * glyphCrests.length);
	for (let k = 0; k < glyphCrests.length; k++) {
		const crest = glyphCrests[k]!;
		const alongCol = Math.cos(crest.angle) / crest.lambda;
		const alongRow = (GLYPH_CELL_RATIO * Math.sin(crest.angle)) / crest.lambda;
		const phase = time / crest.seconds;
		for (let col = 0; col < cols; col++) {
			const a = TAU * ((col + 0.5) * alongCol - phase);
			colSin[k * cols + col] = Math.sin(a);
			colCos[k * cols + col] = Math.cos(a);
		}
		for (let row = 0; row < rows; row++) {
			const b = TAU * (row + 0.5) * alongRow;
			rowSin[k * rows + row] = Math.sin(b);
			rowCos[k * rows + row] = Math.cos(b);
		}
	}
	const touchOn = glyphTouchActive(touch);
	const lift: GlyphTouchLift = {lens: 0, ring: 0};
	for (let row = 0; row < rows; row++) {
		let line = "";
		const y = (row / rows) * 0.35;
		for (let col = 0; col < cols; col++) {
			const i = row * cols + col;
			let value = grid[i]! * mask[i]!;
			if (value > 0.004) {
				const x = (col / cols) * 0.9 + y;
				value *= 1 + 0.1 * (Math.sin(TAU * (breath + x)) - Math.sin(TAU * x));
				if (rise > 0) {
					let wave = 0;
					for (let k = 0; k < glyphCrests.length; k++) {
						// sin(a + b) = sin a cos b + cos a sin b
						wave += glyphCrests[k]!.weight * (colSin[k * cols + col]! * rowCos[k * rows + row]! + colCos[k * cols + col]! * rowSin[k * rows + row]!);
					}
					value *= 1 + rise * wave;
				}
				if (scan) {
					const d = (col + 0.5) / cols - scanCenter;
					const band = Math.abs(d) < 0.28 ? Math.exp(-(d * d) / 0.0049) : 0;
					if (band > 0.01) value += band * (value > 0.75 ? -0.3 : 0.35);
				}
				const h = glyphHash(col, row, seed + 31);
				// A seventh of the cells ever twinkle and each does it for a thirtieth of its 5.9 s turn (0.2 s): about 0.4 % of the cells at any
				// moment, a third of what the first version did, so single cells stop reading as a boil on top of the wave.
				if (h > GLYPH_TWINKLE_FROM) {
					const p = (time * 0.17 + h * 23) % 1;
					if (p < GLYPH_TWINKLE_SHARE) value += (Math.floor(h * 1000) % 2 ? 1 : -1) * Math.sin((Math.PI * p) / GLYPH_TWINKLE_SHARE) * twinkleShift;
				}
			}
			if (touchOn) value = touched(value, mask[i]!, glyphTouchLift(touch!, (col + 0.5) * touch!.cellW, (row + 0.5) * touch!.cellH, lift), touch!.quiet ? touch!.quiet[i]! : 1);
			value = zoned(value, i, zones);
			line += characters[Math.min(last, Math.max(0, Math.round(clamp01(value) * last)))];
		}
		lines[row] = line;
	}
	return lines.join("\n");
}

/**
 * The still field with the touch on it: `glyphText` and the lens and ripples of the pointer, for a field that does not flow
 * (`animate` off) but reacts to the pointer. Without a touch it is `glyphText(grid, mask, cols, rows, ramp)`. `zones` as in `glyphFlowText`.
 */
export function glyphTouchText(
	grid: Float32Array,
	mask: Float32Array,
	cols: number,
	rows: number,
	ramp: readonly string[] | string = glyphRamp,
	touch?: GlyphTouch | null,
	zones?: GlyphZones | null
): string {
	const characters = typeof ramp === "string" ? Array.from(ramp) : ramp;
	const last = characters.length - 1;
	if (last < 1) return "";
	const lines: string[] = new Array(rows);
	const touchOn = glyphTouchActive(touch);
	const lift: GlyphTouchLift = {lens: 0, ring: 0};
	for (let row = 0; row < rows; row++) {
		let line = "";
		for (let col = 0; col < cols; col++) {
			const i = row * cols + col;
			let value = grid[i]! * mask[i]!;
			if (touchOn) value = touched(value, mask[i]!, glyphTouchLift(touch!, (col + 0.5) * touch!.cellW, (row + 0.5) * touch!.cellH, lift), touch!.quiet ? touch!.quiet[i]! : 1);
			value = zoned(value, i, zones);
			line += characters[Math.min(last, Math.max(0, Math.round(clamp01(value) * last)))];
		}
		lines[row] = line;
	}
	return lines.join("\n");
}
