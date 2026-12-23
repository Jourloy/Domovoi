/**
 * What a cell of the `smoke` look of `AtmosphereGlyphField` draws (the `marks` prop, 00.md section 20.7). The engine of `glyph-smoke.ts` only says how strong a cell is
 * (a level, 0 to `SMOKE_LEVELS`) and which of a few marks it holds now (an index that a gust changes); this file says what that looks like. `glyphs` and `letters` are
 * text (the renderer draws the characters with `fillText` once); `digits` is text too; the other four are shapes, rasterised here without a DOM into the same alpha masks the renderer writes
 * into one `ImageData` per frame, so every variant costs the same per-cell work as the text and none calls a canvas function per cell.
 * Pure functions: the same input gives the same masks.
 */
import {smoothstep} from "./glyph-field";
import {SMOKE_LEVELS} from "./glyph-smoke";

/**
 * `glyphs` (default): letters and digits in the monospace of the code font, the look of a terminal. `letters`: lower case Cyrillic only, in the display serif, a book page.
 * `digits`: the digits 0 to 9 only, in the same serif, each centred in its column like a figure in a table, a ledger.
 * `dots`: a round dot per cell whose diameter steps with the level, a halftone. `pixels`: a square block snapped to whole device pixels, the pixel graphics of 00.
 * `strokes`: short rounded strokes along the wind, as wind across grass. `sparkles`: small pixel shapes (dot, plus, star, diamond, heart) that swap as gusts pass.
 */
export type SmokeMarks = "glyphs" | "letters" | "digits" | "dots" | "pixels" | "strokes" | "sparkles";

export const smokeMarkNames: readonly SmokeMarks[] = ["glyphs", "letters", "digits", "dots", "pixels", "strokes", "sparkles"];

/** Lower case Cyrillic, the frequent letters twice as often (no yo and no hard sign: they are rare and tall), no digits and no Latin. */
export const smokeLetters = "оеаинтсрвлкмдпуяыьгзбчйхжшюцэфщ" + "оеаинтсрвлкмдпу";

/**
 * The digits of the `digits` marks, the display serif's lining figures only (Lora draws them by default; a canvas has no `font-variant-numeric`, so the figures of the
 * face are what is drawn, see `WORDMARK_LINING_FIGURES`). A hand-picked weighting, not a statistical one: 0 three times, 1 four, 2 three, 3 and 4 twice, the rest
 * once, so the page of figures has a rhythm instead of an even sprinkle.
 */
export const smokeDigits = "0123456789" + "01234" + "012" + "1";

/** The line directions of a stroke: the half turn is cut into this many steps (a stroke has no head, so PI and 0 are one direction). */
export const SMOKE_STROKE_ANGLES = 16;

/** How the renderer picks the mask of a cell: by its mark alone (text), by its level (a dot, a block), by level and shape, or by level and the direction of the wind. */
export type SmokeMaskKind = "glyph" | "level" | "shape" | "angle";

export type SmokeMarkLook = {
	/** The marks the gust swaps between, one character each (a repeated character is a likelier mark; for shapes the character names the shape, see `smokeMarkMasks`). */
	glyphs: string;
	/** Whether two neighbouring columns share a sample of the smoke (the cell of a character is half as wide as it is high; a square cell is not). */
	pair: boolean;
	/** The least grain of a mark: a mark whose size is the level wants less, so neighbours do not jitter. */
	grain: number;
	/** The side of a square cell in multiples of the `size` of the field (0: the cell of the character, measured from the font). */
	pitch: number;
	kind: SmokeMaskKind;
};

/** The marks of the sparkles: the character is the shape and the repeats are its share. */
const SPARKLE_MARKS = "ooo++**dddh";
/** The jitter of a stroke from the line of the wind: a character is a step of the direction (one of 16 across a half turn). */
const STROKE_JITTER = "-00+";

const LOOKS: Record<SmokeMarks, SmokeMarkLook> = {
	glyphs: {glyphs: "", pair: true, grain: 0.72, pitch: 0, kind: "glyph"},
	letters: {glyphs: smokeLetters, pair: true, grain: 0.72, pitch: 0, kind: "glyph"},
	digits: {glyphs: smokeDigits, pair: true, grain: 0.72, pitch: 0, kind: "glyph"},
	dots: {glyphs: ".", pair: false, grain: 0.9, pitch: 0.9, kind: "level"},
	pixels: {glyphs: ".", pair: false, grain: 0.9, pitch: 0.9, kind: "level"},
	strokes: {glyphs: STROKE_JITTER, pair: false, grain: 0.86, pitch: 1.2, kind: "angle"},
	sparkles: {glyphs: SPARKLE_MARKS, pair: false, grain: 0.72, pitch: 1.35, kind: "shape"},
};

/** The look of a `marks` value. `glyphs` has no string of its own: the renderer keeps `smokeGlyphs` for it. */
export function smokeMarkLook(marks: SmokeMarks): SmokeMarkLook {
	return LOOKS[marks];
}

/**
 * The share of the strength of the field a cell of `level` is drawn with, or `null` for `glyphs` (alpha = level / levels, exactly as before). The text of the code
 * font and a shape weigh differently: a thin letter has little ink, a dot of the same level has a disc of it, so every variant has its own curve.
 *
 * The curve is the linear ramp up to `linearTo` (the strongest level of the faint smoke that stays under the copy, `smokeHazeLevel` of the field times the levels, and at
 * least 3 for the quiet bottom of the smoke), so the contrast of the copy is measured with the same alpha whatever the variant and whatever `--glyph-opacity` the product
 * sets. From there it climbs smoothly to the variant's `PEAK` at the level where the smoke itself tops out, and the headroom of the touch takes the rest up to 1. No step
 * anywhere: a cliff there turns every edge of a cloud into a contour and flattens the inside of it into one tone.
 */
export function smokeMarkGain(marks: SmokeMarks, level: number, linearTo = 3): number | null {
	const peak = PEAK[marks];
	if (!peak) return null;
	const linear = level / SMOKE_LEVELS;
	const from = Math.max(3, Math.min(linearTo, SMOKE_BODY_LEVEL - 1));
	if (level <= from) return linear;
	const start = from / SMOKE_LEVELS;
	if (level <= SMOKE_BODY_LEVEL) return start + (peak - start) * smoothstep(from, SMOKE_BODY_LEVEL, level);
	return peak + (1 - peak) * ((level - SMOKE_BODY_LEVEL) / (SMOKE_LEVELS - SMOKE_BODY_LEVEL));
}

/** The level where the smoke itself tops out (`SMOKE_BODY` of the engine times the levels, rounded up); the touch has the levels above. */
const SMOKE_BODY_LEVEL = 7;

/** The gain of the smoke at its body level for each variant: what the clouds are drawn with (tuned on paper and on an ink panel, see the README of the component). */
const PEAK: Partial<Record<SmokeMarks, number>> = {
	letters: 0.66,
	digits: 0.66,
	dots: 0.82,
	pixels: 0.78,
	strokes: 0.95,
	sparkles: 0.88,
};

/**
 * How far along its size a shape is at `level`, 0 to 1. The smoke itself climbs only to about the seventh level (`SMOKE_BODY`), the rest is the headroom of the touch, so a
 * linear ramp would leave the clouds with marks of half the size they could have and the whole field thin. The marks reach four fifths of their size at the seventh level and
 * the touch takes the last fifth.
 */
export function smokeMarkReach(level: number): number {
	const body = 7;
	return level <= body ? 0.05 + (0.75 * (level - 1)) / (body - 1) : 0.8 + (0.2 * (level - body)) / (SMOKE_LEVELS - body);
}

/** The step (0 to `SMOKE_STROKE_ANGLES` - 1) that the line of the wind (radians, 0 to PI) falls in. */
export function smokeStrokeStep(line: number): number {
	const step = Math.round((line / Math.PI) * SMOKE_STROKE_ANGLES) % SMOKE_STROKE_ANGLES;
	return step < 0 ? step + SMOKE_STROKE_ANGLES : step;
}

/** The masks of a shape variant for a cell of `cellW` by `cellH` CSS px at `scale` device px per CSS px. */
export type SmokeShapeMasks = {
	w: number;
	h: number;
	pad: number;
	masks: Uint8Array;
	/** For a mark (a position in the string of marks): its mask within a level (`shape`), or the step of the direction it is off the wind by (`angle`). */
	index: Int8Array;
	kind: SmokeMaskKind;
	/** The masks of one level. */
	perLevel: number;
};

/** A pixel of air on either side of the cell, as in the atlas of the text. */
const PAD = 1;
/** How far a stroke may reach past the cell across, in sides of the cell: neighbouring strokes of a row overlap into one line, as hatching does. */
const STROKE_OVERHANG = 0.3;

const clamp = (value: number, from: number, to: number) => (value < from ? from : value > to ? to : value);

/**
 * The masks of `dots`, `pixels`, `strokes` and `sparkles`, in the layout of the atlas of the text: one mask of `w` by `h` (the cell and a pixel of air each side) in
 * a flat array, the masks of level 1 first. `dots` and `pixels` have one mask per level, `sparkles` five (the shapes, by the characters of `glyphs`: `o` dot, `+` plus,
 * `*` star, `d` diamond, `h` heart), `strokes` sixteen (the directions across a half turn; the `glyphs` characters `-`, `0` and `+` put a cell a step off the wind).
 * Text variants have no masks here (`null`).
 */
export function smokeMarkMasks(marks: SmokeMarks, cellW: number, cellH: number, scale: number, glyphs: string = LOOKS[marks].glyphs): SmokeShapeMasks | null {
	const look = LOOKS[marks];
	if (look.kind === "glyph") return null;
	const h = Math.ceil(cellH * scale);
	const side = Math.min(Math.ceil(cellW * scale), h);
	// Only strokes reach past their cell (across: the renderer pads the left and the right of a mask, not the top and the bottom).
	const pad = marks === "strokes" ? Math.max(PAD, Math.ceil(side * STROKE_OVERHANG)) : PAD;
	const w = Math.ceil(cellW * scale) + 2 * pad;
	const cw = w - 2 * pad;
	const perLevel = look.kind === "level" ? 1 : look.kind === "shape" ? SPARKLE_SHAPES.length : SMOKE_STROKE_ANGLES;
	const masks = new Uint8Array(w * h * perLevel * SMOKE_LEVELS);
	const mask = (level: number, variant: number) => masks.subarray(((level - 1) * perLevel + variant) * w * h, ((level - 1) * perLevel + variant + 1) * w * h);
	for (let level = 1; level <= SMOKE_LEVELS; level++) {
		const t = smokeMarkReach(level);
		if (marks === "dots") dot(mask(level, 0), w, h, side, t);
		else if (marks === "pixels") pixel(mask(level, 0), w, h, pad, cw, side, t);
		else if (marks === "strokes") for (let step = 0; step < SMOKE_STROKE_ANGLES; step++) stroke(mask(level, step), w, h, side, scale, t, (step * Math.PI) / SMOKE_STROKE_ANGLES);
		else for (let shape = 0; shape < SPARKLE_SHAPES.length; shape++) sparkle(mask(level, shape), w, h, pad, cw, side, level, SPARKLE_SHAPES[shape]!);
	}
	const index = new Int8Array(glyphs.length);
	for (let i = 0; i < glyphs.length; i++) {
		const ch = glyphs[i]!;
		index[i] = look.kind === "shape" ? Math.max(0, SPARKLE_NAMES.indexOf(ch)) : look.kind === "angle" ? (ch === "-" ? -1 : ch === "+" ? 1 : 0) : 0;
	}
	return {w, h, pad, masks, index, kind: look.kind, perLevel};
}

/** A disc: the diameter climbs from a speck (a tenth of the cell, never under a pixel and a half) to almost the whole cell, and its edge is anti-aliased. */
function dot(out: Uint8Array, w: number, h: number, side: number, t: number) {
	const diameter = Math.max(1.5, side * (0.1 + 0.86 * Math.pow(t, 0.9)));
	const radius = diameter / 2;
	const cx = w / 2;
	const cy = h / 2;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
			out[y * w + x] = Math.round(255 * clamp(radius - d + 0.5, 0, 1));
		}
	}
}

/** A square block of whole device pixels: one pixel at the least level, nearly the whole cell at the greatest, centred, no anti-aliasing. */
function pixel(out: Uint8Array, w: number, h: number, pad: number, cw: number, side: number, t: number) {
	const most = Math.max(2, Math.floor(side * 0.92));
	const size = clamp(1 + Math.floor((most - 1) * Math.pow(t, 1.05)), 1, most);
	const x0 = pad + Math.floor((cw - size) / 2);
	const y0 = Math.floor((h - size) / 2);
	for (let y = y0; y < y0 + size; y++) {
		for (let x = x0; x < x0 + size; x++) out[y * w + x] = 255;
	}
}

/**
 * A capsule along the direction `theta` (radians, y down): the length climbs from a dot to almost the whole side of the cell, the thickness a little with it. Every
 * pixel takes the distance to the axis, so the ends are round and the edge is anti-aliased.
 */
function stroke(out: Uint8Array, w: number, h: number, side: number, scale: number, t: number, theta: number) {
	const thick = clamp(1.25 * scale + 0.45, 1.7, 4) * (0.8 + 0.55 * t);
	// A stroke along the row may run a third past its cell; a steep one must stay inside the height (nothing is padded there).
	const reach = Math.min(side * (1 + 2 * STROKE_OVERHANG * 0.75), (side * 0.98) / Math.max(0.2, Math.abs(Math.sin(theta))));
	const length = thick + (reach - thick) * Math.pow(t, 0.8);
	const half = Math.max(0, (length - thick) / 2);
	const dx = Math.cos(theta);
	const dy = Math.sin(theta);
	const cx = w / 2;
	const cy = h / 2;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const px = x + 0.5 - cx;
			const py = y + 0.5 - cy;
			// The point of the axis nearest the pixel.
			const along = clamp(px * dx + py * dy, -half, half);
			const d = Math.hypot(px - dx * along, py - dy * along);
			out[y * w + x] = Math.round(255 * clamp(thick / 2 - d + 0.5, 0, 1));
		}
	}
}

/** The shapes of the sparkles, in the order of `SPARKLE_NAMES`. */
const SPARKLE_NAMES = "o+*dh";
const SPARKLE_SHAPES = [0, 1, 2, 3, 4] as const;

/**
 * The pixel drawings of a mark at 1, 3, 5 and 7 cells across: a mark grows by changing drawing, not by scaling it, so its pixels stay the size they are. The solid dot
 * stops at 6 (a solid disc of 7 outweighs the rings and rays of the others).
 */
const SPARKLE_BITMAPS: readonly (readonly string[][])[] = [
	// dot
	[["X"], ["XX", "XX"], [".XXX.", "XXXXX", "XXXXX", "XXXXX", ".XXX."], [".XXXX.", "XXXXXX", "XXXXXX", "XXXXXX", "XXXXXX", ".XXXX."]],
	// plus
	[["X"], [".X.", "XXX", ".X."], ["..X..", "..X..", "XXXXX", "..X..", "..X.."], ["...X...", "...X...", "...X...", "XXXXXXX", "...X...", "...X...", "...X..."]],
	// four-point star: thin rays, a fat middle
	[["X"], [".X.", "XXX", ".X."], ["..X..", ".XXX.", "XXXXX", ".XXX.", "..X.."], ["...X...", "...X...", "..XXX..", "XXXXXXX", "..XXX..", "...X...", "...X..."]],
	// diamond: a ring
	[["X"], [".X.", "X.X", ".X."], ["..X..", ".X.X.", "X...X", ".X.X.", "..X.."], ["...X...", "..X.X..", ".X...X.", "X.....X", ".X...X.", "..X.X..", "...X..."]],
	// heart
	[["X"], ["X.X", "XXX", ".X."], [".X.X.", "XXXXX", "XXXXX", ".XXX.", "..X.."], [".XX.XX.", "XXXXXXX", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."]],
];

/**
 * One sparkle: the drawing grows with the level (a speck up to the second level, three cells across to the fourth, five to the sixth, seven beyond), every pixel of it a
 * block of `unit` device pixels, the whole centred in the cell.
 */
function sparkle(out: Uint8Array, w: number, h: number, pad: number, cw: number, side: number, level: number, shape: number) {
	const unit = Math.max(1, Math.floor((side * 0.92) / 7));
	const rank = level <= 2 ? 0 : level <= 4 ? 1 : level <= 6 ? 2 : 3;
	const rows = SPARKLE_BITMAPS[shape]![rank]!;
	// The speck climbs from a thin block to a full unit.
	const block = rank === 0 ? (level === 1 ? Math.max(1, Math.round(unit * 0.6)) : unit) : unit;
	const size = rows.length * block;
	const x0 = pad + Math.floor((cw - size) / 2);
	const y0 = Math.floor((h - size) / 2);
	for (let row = 0; row < rows.length; row++) {
		for (let col = 0; col < rows[row]!.length; col++) {
			if (rows[row]![col] !== "X") continue;
			for (let y = 0; y < block; y++) {
				for (let x = 0; x < block; x++) {
					const px = x0 + col * block + x;
					const py = y0 + row * block + y;
					if (px >= 0 && px < w && py >= 0 && py < h) out[py * w + px] = 255;
				}
			}
		}
	}
}
