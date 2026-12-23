"use client";

import {useEffect, useRef, type CSSProperties, type HTMLAttributes} from "react";
import {
	GLYPH_LENS_RADIUS,
	GLYPH_HAZE_ALPHA,
	GLYPH_HAZE_BLUR,
	GLYPH_HAZE_MAX,
	GLYPH_HAZE_PERIOD,
	GLYPH_RIPPLE_LIMIT,
	GLYPH_RIPPLE_MAX_AGE,
	allCorners,
	clearCorners,
	copyPlacements,
	glyphFlowText,
	glyphHazeLine,
	glyphQuietCells,
	glyphQuietHaze,
	glyphQuietLevel,
	glyphRamp,
	glyphText,
	glyphTouchText,
	noCorners,
	placementMask,
	waveFlowGrid,
	waveGrid,
	type GlyphCorners,
	type GlyphLens,
	type GlyphPlacement,
	type GlyphQuietRect,
	type GlyphRipple,
	type GlyphTouch,
	type GlyphZones,
} from "../../glyph-field";
import {SMOKE_LEVELS, SMOKE_WIND_SPEED, smokeFill, smokeFrame, smokeGlyphs, smokeWind, smokeWindLine, type SmokeFrame, type SmokeLayout, type SmokeTrail} from "../../glyph-smoke";
import {smokeDigits, smokeLetters, smokeMarkLook, smokeStrokeStep, type SmokeMarks} from "../../glyph-smoke-marks";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "../../motion-gate";
import {cellCoverage, drawSource, type SamplingSource} from "../../source-sampling";
import {cn} from "../../utils";
import styles from "./glyph-field.module.css";
import {drawSmoke, smokeAtlas, smokeScale, type SmokeAtlas, type SmokeBuffer, type SmokeColour, type SmokePaint} from "./smoke";
import {
	COPY_ROLES,
	COVERED_ATTRIBUTE,
	QUIET_ATTRIBUTE,
	copyMuted,
	drawQuietMap,
	findQuietElements,
	findStage,
	hazeBlur,
	hazeBounds,
	hazeShape,
	hazeShapeCanvas,
	measureQuiet,
	quietKey,
	readColour,
	type HazeShape,
} from "./quiet";

export {glyphRamp, type GlyphPlacement};

/**
 * What a cell of the `smoke` look draws (00.md section 20.7): `glyphs` (default) letters and digits of the code font; `letters` lower case Cyrillic in the display serif;
 * `digits` the digits 0 to 9 in the same serif, a ledger; `dots` a round dot whose diameter steps with the strength; `pixels` square blocks of whole device pixels; `strokes` short rounded strokes along the wind;
 * `sparkles` small pixel shapes (dot, plus, star, diamond, heart) that swap as gusts pass. Only the smoke has marks: the `ramp` look ignores the prop.
 */
export type AtmosphereGlyphMarks = SmokeMarks;

/**
 * What the field is made of. `wave` is procedural hills massing at the edges (`seed` makes a second field differ; `spread`, 0 to 1,
 * widens them over the whole box and adds a faint ambient texture above them: it is 1 by itself with `placement="full"`, 0 otherwise);
 * `text` is fitted to the box and sampled (Lora 700 by default); `image` is sampled by luminance, dark parts dense;
 * `path` is an SVG path (`width` and `height` are its coordinates, 100 by 100 when omitted) fitted to the box.
 */
export type AtmosphereGlyphSource =
	| {type: "wave"; seed?: number; spread?: number}
	| {type: "text"; text: string; fontFamily?: string; fontWeight?: number}
	| {type: "image"; src: string}
	| {type: "path"; d: string; width?: number; height?: number};

export type AtmosphereGlyphFieldProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** Default `{type: "wave"}`. */
	source?: AtmosphereGlyphSource;
	/**
	 * `full` (recommended for a hero and a closing call): the field covers the whole panel (it fades only over the last 3% of the width
	 * and 6% of the height at each edge), and the copy on it is kept readable by quiet zones (`data-a00-glyph-quiet`, or the `quiet`
	 * selector below), where the sharp characters thin out and vanish and a soft haze takes their place (the same characters of the same field,
	 * drawn small and stretched, so lightly blurred, at a contrast-safe whisper of a strength) and the wave still passes through. `sides` (default): the centre 46% stays clear with a smooth mask, a mass on
	 * both edges, for a centred hero; `start` and `end`: one mass on one side (the inline-start or inline-end half stays clear of it on
	 * the other), for a hero whose copy stands on the other side; `bottom`: a vertical fade that grows toward the lower edge, for a
	 * closing call. The three that keep room for copy (`sides`, `start`, `end`) are hidden below `hideBelow`.
	 */
	placement?: GlyphPlacement;
	/**
	 * Container width in px under which `sides`, `start` and `end` draw nothing (default 480): on a phone the copy runs edge to
	 * edge, and two thin strips beside it read as a rendering fault. `0` keeps them at every width (the clear share grows to
	 * 70% on a narrow box). `bottom` and `full` ignore it.
	 */
	hideBelow?: number;
	/**
	 * The corners the marks of the parent sit on (`AtmosphereMarks`) stay clear of characters. `"auto"` (default) finds the marks
	 * by itself: an ancestor that has a marks element as a direct child and whose corner is within 48 px of a corner of the
	 * field. `true` clears all four corners, a number clears them by that many px (default 36: the marks end 24 to 28 px from
	 * the corner, and 8 px of air), `false` never clears.
	 */
	clearCorners?: "auto" | boolean | number;
	/**
	 * The loop (00.md section 20.11). `"auto"` (default): the field flows unless the viewer asks for reduced motion;
	 * `true` is the same request spelled out, `false` keeps the field still. The hills flow horizontally, the intensity
	 * breathes, a rare cell twinkles, and a text, an image or a path gets a soft scan band. Always static under reduced motion;
	 * held on its current frame while off screen, in a hidden tab and under the global pause (`data-a00-motion="paused"`).
	 */
	animate?: boolean | "auto";
	/**
	 * The reaction to the pointer (00.md section 20.11). `"auto"` (default): the field reacts; `true`
	 * is the same request spelled out, `false` keeps the field deaf. Within about 180 px of a mouse the characters densify and
	 * brighten (a lens), a moving mouse sends ripples across the field that fade out, a tap on a touch screen sends one. Only for a
	 * fine hovering pointer (`(hover: hover) and (pointer: fine)`) and, for the tap, a touch screen; never under reduced motion or
	 * the global pause. The field stays `pointer-events: none`: the events are listened to on the window. The reaction never puts a
	 * character where the placement keeps the field clear, so it never lies behind the copy.
	 */
	pointer?: boolean | "auto";
	/**
	 * A CSS selector of elements that are quiet zones besides the ones marked `data-a00-glyph-quiet`: where the product cannot put the
	 * attribute on the element (the text column of a hero that the hero renders itself). Searched in the stage of the field: the
	 * ancestor marked `data-a00-glyph-stage`, otherwise the outermost ancestor that holds no other field, below `main`.
	 */
	quiet?: string;
	/** Font size of a character in px (default 12; the cell is about 7.2 by 14 px). */
	size?: number;
	/** Characters from empty to dense. Default ` .·:-=+*#%@`. */
	ramp?: string;
	/**
	 * How the field is drawn. `ramp`: the characters of `ramp` by density in one `<pre>` (dense marks deep in the mass, dots at its edge).
	 * `smoke`: letters and digits in a slowly curling smoke on a `<canvas>`, every character with its own strength, as on the background of
	 * the Claude app: the field fades in, wisps and clouds drift with a wind that turns now and then, characters change as gusts pass, a press
	 * sends a ring of an uneven shape and the characters it crosses glow in the tint for a while, so do the characters a mouse passes over. `"auto"` (default): `smoke` for a `wave` that covers the panel (`placement="full"`), `ramp` otherwise. `smoke` draws
	 * the procedural smoke whatever the source (a `text`, `image` or `path` source keeps `ramp` under `"auto"`).
	 */
	look?: "auto" | "ramp" | "smoke";
	/**
	 * What every cell of the `smoke` look draws (default `"glyphs"`, letters and digits of the code font: the look of a terminal, which suits technical products). The
	 * wind, the gusts, the reveal, the rings, the glow, the quiet zones, `--glyph-tint` and `--glyph-smoke-strength` are the same for every value; only the mark changes.
	 * `"letters"`: lower case Cyrillic in the display serif (editorial, a page of a book). `"digits"`: the digits 0 to 9 in the same serif, lining figures, each centred in its
	 * column (a ledger, a page of figures: tables, reports, finance). `"dots"`: a halftone dot per cell, its diameter stepping with the level (print,
	 * soft). `"pixels"`: square pixel blocks of whole device pixels, its size stepping with the level (neutral, as the pixel graphics of 00). `"strokes"`: short rounded
	 * strokes along the current wind, turning with it (calm, natural). `"sparkles"`: small pixel shapes (dot, plus, star, diamond, heart) that change as gusts pass, so the
	 * field twinkles (playful; with `--glyph-tint` the lit ones take the colour of the product). Ignored by the `ramp` look.
	 */
	marks?: AtmosphereGlyphMarks;
};

/** The size of the letters of the `letters` marks in the size of the field (a serif reads worse than a monospace of the same size), the room around a letter and the lines of its cell. */
const LETTER_SCALE = 1.3;
const LETTER_ADVANCE = 1.32;
const LETTER_LINE = 1.5;
/** The same for the `digits` marks: the figures stand as tall as capitals, so they are smaller than the letters, and a ledger sets its rows closer. */
const DIGIT_SCALE = 1.2;
const DIGIT_ADVANCE = 1.25;
const DIGIT_LINE = 1.6;

/** Distance in px a corner clear square reaches from the corner: the marks sit 12 to 16 px in and are 11 to 12 px long (they end 24 to 28 px from the corner), and 8 px of air. */
const CORNER_RADIUS = 36;
/** A marks parent counts for a corner of the field when its own corner is this close to it. */
const CORNER_REACH = 48;
/** Default `hideBelow`. */
const HIDE_BELOW = 480;
/**
 * The strength of the `smoke` look when neither the product (`--glyph-opacity`) nor the surface (`--glyph-smoke-strength`: 0.42 on paper, 0.55 in an ink panel, in the CSS)
 * says one: the alpha of ink of its brightest characters (a ring or the lens; the smoke itself climbs to about 0.6 of it). The ceiling is the field's 0.65.
 */
const SMOKE_STRENGTH = 0.5;

/** The samples of a cell on the canvas: the cell is about 7.2 by 14 px, so 3 by 6 gives near-square samples. */
const SAMPLE_X = 3;
const SAMPLE_Y = 6;
const MAX_COLS = 400;
const MAX_ROWS = 200;
/** Frames per second of the loop (the budget of 00.md section 20.11 is 24). A character field does not need more, and every frame rewrites the text. */
const LOOP_FPS = 22;
/** Time constants of the lens in seconds: it comes to the pointer quickly and lets go slowly. */
const LENS_IN = 0.07;
const LENS_OUT = 0.38;
/** The lens follows the pointer with this time constant; a ripple is sent after the pointer has travelled this many px, at most every `RIPPLE_GAP` ms. */
const LENS_FOLLOW = 0.05;
const RIPPLE_TRAVEL = 78;
const RIPPLE_GAP = 150;

/**
 * Size of one character cell of the `<pre>`: the advance of its monospace face and its line height; the font as a canvas takes it, and where the baseline of a
 * character stands in its line (the half-leading of the line box plus the ascent of the face), for the haze that draws the same characters. `baseline` is 0 where
 * the browser cannot say (the haze then centres the characters in the line).
 */
function measureCell(element: HTMLElement, canvas: HTMLCanvasElement) {
	const style = getComputedStyle(element);
	const fontSize = parseFloat(style.fontSize) || 12;
	const lineHeight = parseFloat(style.lineHeight) || Math.round((fontSize * 7) / 6);
	const font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
	const ctx = canvas.getContext("2d");
	let advance = 0;
	let baseline = 0;
	if (ctx) {
		ctx.font = font;
		const metrics = ctx.measureText("0".repeat(100));
		advance = metrics.width / 100;
		const ascent = metrics.fontBoundingBoxAscent;
		const descent = metrics.fontBoundingBoxDescent;
		if (Number.isFinite(ascent) && Number.isFinite(descent) && ascent + descent > 0) baseline = (lineHeight - (ascent + descent)) / 2 + ascent;
	}
	return {cellW: advance > 0 ? advance : fontSize * 0.6, cellH: lineHeight, font, baseline, fontSize};
}

/** The display serif of the theme (`--a00-font-display`, the face of the headings) as a CSS font family, the way the `text` source reads it. */
function displayFamily(root: HTMLElement): string {
	return getComputedStyle(root).getPropertyValue("--a00-font-display").trim() || "Georgia, serif";
}

/**
 * The cell of a mark other than the code font's characters. `letters` is the display serif at a larger size with room round each letter (the cell of the serif, from
 * its own advance, measured on the canvas); `digits` is the same serif with a column as wide as the widest figure. The shapes are square cells whose side follows the `size` of the field (the characters are half as wide as they are high,
 * a halftone on that grid would look like columns); `pixels` snaps the side to whole device pixels so every block lands on the pixel grid.
 */
function markCell(marks: SmokeMarks, base: ReturnType<typeof measureCell>, root: HTMLElement, canvas: HTMLCanvasElement, scale: number): ReturnType<typeof measureCell> {
	if (marks === "letters" || marks === "digits") {
		const digits = marks === "digits";
		const fontSize = base.fontSize * (digits ? DIGIT_SCALE : LETTER_SCALE);
		const font = `500 ${fontSize}px ${displayFamily(root)}`;
		const lineHeight = fontSize * (digits ? DIGIT_LINE : LETTER_LINE);
		const ctx = canvas.getContext("2d");
		let advance = 0;
		let baseline = 0;
		if (ctx) {
			ctx.font = font;
			const metrics = ctx.measureText(digits ? smokeDigits : smokeLetters);
			// The letters take the mean advance; the figures are in columns, so the widest figure sets the column (a zero beside a zero must not touch).
			if (digits) for (const figure of "0123456789") advance = Math.max(advance, ctx.measureText(figure).width);
			else advance = metrics.width / smokeLetters.length;
			const ascent = metrics.fontBoundingBoxAscent;
			const descent = metrics.fontBoundingBoxDescent;
			if (Number.isFinite(ascent) && Number.isFinite(descent) && ascent + descent > 0) baseline = (lineHeight - (ascent + descent)) / 2 + ascent;
		}
		return {cellW: (advance > 0 ? advance : fontSize * (digits ? 0.64 : 0.55)) * (digits ? DIGIT_ADVANCE : LETTER_ADVANCE), cellH: lineHeight, font, baseline, fontSize};
	}
	const side = base.fontSize * smokeMarkLook(marks).pitch;
	const pitch = marks === "pixels" ? Math.max(4, Math.round(side * scale)) / scale : side;
	return {...base, cellW: pitch, cellH: pitch, baseline: 0};
}

/**
 * The corners of the field that have marks of an ancestor on them. Looks up the ancestors of the field (at most eight) for a
 * visible `[data-slot="marks"]` among their direct children and compares the corners of that ancestor with the field's.
 */
function detectCorners(root: HTMLElement): GlyphCorners {
	const found = {...noCorners};
	const box = root.getBoundingClientRect();
	let ancestor = root.parentElement;
	for (let depth = 0; ancestor && depth < 8; depth++, ancestor = ancestor.parentElement) {
		const marks = Array.from(ancestor.children).find(
			child => child !== root && child.getAttribute("data-slot") === "marks" && getComputedStyle(child).display !== "none"
		);
		if (!marks) continue;
		const outer = ancestor.getBoundingClientRect();
		const near = (a: number, b: number) => Math.abs(a - b) <= CORNER_REACH;
		const left = near(box.left, outer.left);
		const right = near(box.right, outer.right);
		const top = near(box.top, outer.top);
		const bottom = near(box.bottom, outer.bottom);
		found.tl ||= left && top;
		found.tr ||= right && top;
		found.bl ||= left && bottom;
		found.br ||= right && bottom;
	}
	return found;
}

/** Intensity of every cell from a text, a path or an image: the canvas pass of AtmosphereDotArt, one cell per character. */
async function sampleGrid(
	input: Exclude<AtmosphereGlyphSource, {type: "wave"}>,
	cols: number,
	rows: number,
	family: string,
	cancelled: () => boolean,
	onImage: (image: HTMLImageElement) => void
): Promise<Float32Array | null> {
	const w = cols * SAMPLE_X;
	const h = rows * SAMPLE_Y;
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d", {willReadFrequently: true});
	if (!ctx) throw new Error("Canvas unavailable");
	const drawn = await drawSource(ctx, input as SamplingSource, w, h, {
		inset: Math.round(Math.min(w, h) * 0.04),
		family,
		weight: 700,
		cancelled,
		onImage,
	});
	if (!drawn) return null;
	const pixels = ctx.getImageData(0, 0, w, h).data;
	const sampling = input.type === "image" ? "luminance" : "alpha";
	const grid = new Float32Array(cols * rows);
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			const coverage = cellCoverage(
				pixels,
				w,
				w,
				h,
				col * SAMPLE_X,
				(col + 1) * SAMPLE_X,
				row * SAMPLE_Y,
				(row + 1) * SAMPLE_Y,
				sampling
			);
			grid[row * cols + col] = Math.pow(coverage, 0.85);
		}
	}
	return grid;
}

/**
 * A field of monospace characters behind the content of a section (00.md section 20.7): the ASCII mass of
 * a hero or a closing call. One `<pre>` filled from a ramp of characters by an intensity grid; decorative, so it is
 * `aria-hidden`, takes no pointer and cannot be selected. It fills the nearest positioned ancestor (`inset: 0`) and
 * sits behind that ancestor's content. The server renders the empty `<pre>`, the browser fills it after mount, so nothing shifts.
 * Print and forced colours do not show it (`display: none`, and nothing is computed).
 *
 * Quiet zones (copy standing on the field, `data-a00-glyph-quiet` or `quiet`): the zone is the extent of the text of the element (line by line), and under it
 * the characters thin out by cell (the share of `glyphQuietShare`, 0 under the copy, back to 1 over 96 px: no mask over the text, which a layer repainted 22 times a
 * second pays for) while a haze takes their place: a `<canvas>` with the SAME characters the field has there (the density before the thinning, turned into the ramp by
 * the same rule), drawn at one pixel per `--glyph-haze-blur` CSS px (1.5 by default) and stretched once per picture onto the canvas the page shows, which is the light blur, multiplied by the shape of the zones
 * (the strength is in its alpha: `--glyph-haze-default`, 0.06 of ink for a character before the softening on paper, 0.08 in an ink panel, ceilings `--glyph-haze-limit`).
 * It is rewritten four times a second at most, and not at all while the field is off screen, paused or still. The copy on the field takes the muted tone of the hook
 * `--glyph-copy-muted` (inline custom properties on every zone element; a shade darker than the plain muted tone), so the muted text keeps 4.5:1 at its worst pixel.
 *
 * The colour is `--a00-ink` (it follows the ink scope), the strength `--glyph-opacity` (0.5 on paper and in an ink
 * panel alike; the CSS never goes above 0.65, the documented maximum of 00.md section 20.7). The field is static unless it is
 * animated (`animate`, on by default, section 20.11): crests run across it, the hills flow, a rare cell twinkles.
 * It also reacts to the pointer (`pointer`, on by default): a lens of denser characters under a mouse and ripples that spread
 * from it. A changing source or size re-samples, a resize re-samples after 140 ms. The corners where the marks of the parent sit
 * are kept clear (`clearCorners`), and `sides`, `start` and `end` draw nothing on a container narrower than `hideBelow`.
 */
export function AtmosphereGlyphField({
	source = {type: "wave"},
	placement = "sides",
	hideBelow = HIDE_BELOW,
	clearCorners: corners = "auto",
	animate = "auto",
	pointer = "auto",
	quiet,
	size,
	ramp = glyphRamp,
	look = "auto",
	marks = "glyphs",
	className,
	style,
	...props
}: AtmosphereGlyphFieldProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const preRef = useRef<HTMLPreElement>(null);
	const hazeRef = useRef<HTMLCanvasElement>(null);
	const smokeRef = useRef<HTMLCanvasElement>(null);
	const sourceKey = JSON.stringify(source);
	const smoke = look === "smoke" || (look === "auto" && source.type === "wave" && placement === "full");
	useEffect(() => {
		const root = rootRef.current;
		const pre = preRef.current;
		const haze = hazeRef.current;
		const smokeCanvas = smokeRef.current;
		// The canvas of the smoke is in the markup only for the `smoke` look (the root of a `ramp` field holds its <pre> and nothing else).
		if (!root || !pre || !haze || (smoke && !smokeCanvas)) return;
		const input = JSON.parse(sourceKey) as AtmosphereGlyphSource;
		const measure = document.createElement("canvas");
		let alive = true;
		let generation = 0;
		let cols = 0;
		let rows = 0;
		let cellW = 7.2;
		let cellH = 14;
		let grid: Float32Array | null = null;
		let live: Float32Array | null = null;
		let mask: Float32Array | null = null;
		let loading: HTMLImageElement | undefined;
		let onScreen = true;
		let frame = 0;
		let resizeTimer = 0;
		let first = true;
		let written = "";
		const seed = input.type === "wave" ? (input.seed ?? 0) : 0;
		// The wave covers the whole box with `full` (the field is the background of the panel), and masses at the edges otherwise.
		const spread = input.type === "wave" ? Math.max(0, Math.min(1, input.spread ?? (placement === "full" ? 1 : 0))) : 0;
		const characters = Array.from(ramp);

		// The loop: `clock` counts the seconds the loop has run (it does not advance while the field is held), `lastTick` is the
		// `performance.now()` of the previous paint. A timer, not `requestAnimationFrame`: the field paints 22 times a second, and a frame
		// callback would wake the main thread at the rate of the display (120 times a second) to do nothing 5 times out of 6.
		let clock = 0;
		let lastTick = 0;
		let lastRun = -1e9;
		let touched = false;
		// What the state of the page allows now (set by `syncLoop`): the loop wanted and running, the pointer wanted and listened to.
		let wantsLoop = false;
		let flowing = false;
		let listening = false;

		// The pointer: where it is (client px), whether it moved since it was read, how far it has travelled since the last ripple, a pending tap.
		const ptr = {x: 0, y: 0, has: false, dirty: false, travelled: 0, tapX: 0, tapY: 0, tapPower: 0, tap: false};
		const lens: GlyphLens = {x: 0, y: 0, strength: 0};
		let ripples: GlyphRipple[] = [];
		let lastRippleAt = -1e9;
		let origin: {left: number; top: number; width: number; height: number} | null = null;
		let scrolled = true;
		let fine: MediaQueryList | null = null;

		// The quiet zones (00.md 20.7): `mask` is the placement with the corners cleared, `quietCells` the share of the characters that remain per cell (0 under
		// the copy, back to 1 over the feather): the text is multiplied by it, and so are the lens and the ripples. `quietSignature` tells whether the zones moved.
		let quietCells: Float32Array | null = null;
		let quietSignature = "";
		let quietMapUrl: string | null = null;
		// The haze: the characters of the field behind the copy, drawn small and stretched onto the canvas of the page (see GLYPH_HAZE_*). `hazeOn` while the zones exist and the canvas
		// can be drawn on; `density` is filled by the text functions only for the pictures the haze takes (at most every GLYPH_HAZE_PERIOD ms while the loop flows, every
		// picture of a still field); `hazeShapeImage` is the shape of the zones with the strength in its alpha, which the characters are multiplied by.
		let hazeOn = false;
		let hazeFrame: HazeShape | null = null;
		let hazeCtx: CanvasRenderingContext2D | null = null;
		let hazeSmall: HTMLCanvasElement | null = null;
		let hazeSmallCtx: CanvasRenderingContext2D | null = null;
		let hazeShapeImage: HTMLCanvasElement | null = null;
		let density: Float32Array | null = null;
		let cellFont = "";
		let cellBaseline = 0;
		let lastHazeAt = -1e9;
		let inkColour: [number, number, number] = [24, 25, 24];
		const zones: GlyphZones = {share: null, density: null};
		// The `smoke` look: the layout and the frame of the smoke (a level and a character per cell), the faint smoke that stays in the quiet zones (`smokeHaze`, its
		// strength `smokeHazeLevel` as a share of the field's), how a frame is drawn (the masks of the characters, the pixels of the canvas) and the colour of the ink,
		// read again at most once a second (the scope of the field may change: an ink panel is light).
		let smokeLayout: SmokeLayout | null = null;
		let smokeState: SmokeFrame | null = null;
		let smokeHaze: Float32Array | null = null;
		let smokeHazeLevel = 0;
		let smokePaint: SmokePaint | null = null;
		let smokeMasks: SmokeAtlas | null = null;
		let smokeBuffer: SmokeBuffer | null = null;
		let smokeInkAt = -1e9;
		let smokeInk: [number, number, number] = [24, 25, 24];
		let smokeTint: SmokeColour | null = null;
		// What the cells of the smoke draw. The code font is the default and the only mark the `<pre>` of the field can measure; any other brings its own cell.
		const mark: SmokeMarks = smoke ? marks : "glyphs";
		// The motion of the smoke: how far the wind has carried it (px), the seconds since the last frame (its glow fades by them), the path of the mouse
		// since the last frame (segments in px of the root) and where the path stands now (null while the pointer is away).
		const smokeWindAt = {x: 0, y: 0};
		let smokeDt = 0;
		let trail: SmokeTrail[] = [];
		let trailFrom: {x: number; y: number} | null = null;
		let quietTimer = 0;
		let quietGeneration = 0;
		let stage: HTMLElement | null = null;
		const quietSelector = quiet ? `[${QUIET_ATTRIBUTE}], ${quiet}` : `[${QUIET_ATTRIBUTE}]`;
		// The elements that are zones now, and what their inline custom properties were before the field wrote the muted tone of the copy.
		const covered = new Map<HTMLElement, Record<string, string>>();

		let lastWidth = 0;
		let lastHeight = 0;
		const write = (text: string) => {
			if (text === written) return;
			written = text;
			pre.textContent = text;
		};
		/** Gives the copy on the field its darker muted tone (inline custom properties, because a stylesheet of this component cannot select an element it does not own) and marks it. */
		const cover = (elements: readonly HTMLElement[]) => {
			const next = new Set(elements);
			for (const [element, before] of covered) {
				if (next.has(element)) continue;
				for (const name of COPY_ROLES) {
					if (before[name]) element.style.setProperty(name, before[name]!);
					else element.style.removeProperty(name);
				}
				element.removeAttribute(COVERED_ATTRIBUTE);
				covered.delete(element);
			}
			for (const element of next) {
				if (!covered.has(element)) {
					covered.set(element, Object.fromEntries(COPY_ROLES.map(name => [name, element.style.getPropertyValue(name)])));
					element.style.setProperty(COPY_ROLES[1], `var(${COPY_ROLES[0]})`);
					element.style.setProperty(COPY_ROLES[2], `var(${COPY_ROLES[0]})`);
					element.setAttribute(COVERED_ATTRIBUTE, "");
				}
				// Worked out again at every look: the scope of the element (paper, ink) may have changed.
				element.style.setProperty(COPY_ROLES[0], copyMuted(element));
			}
		};
		/** The haze is switched on with the zones (the canvas is shown by the CSS under `data-quiet="masked"`) and emptied when it goes. */
		const setHaze = (on: boolean) => {
			hazeOn = on;
			if (!on) {
				hazeFrame = null;
				hazeShapeImage = null;
				hazeSmall = null;
				hazeSmallCtx = null;
				hazeCtx = null;
				density = null;
				haze.width = 0;
				haze.height = 0;
				haze.style.removeProperty("width");
				haze.style.removeProperty("height");
				haze.style.removeProperty("translate");
				delete haze.dataset.alpha;
				delete haze.dataset.blur;
			}
		};
		/**
		 * The next picture of the haze: the characters the last picture left (the density, turned into the ramp by the rule of the sharp layer) are drawn in the ink on the small bitmap
		 * (one pixel per `blur` CSS px) and multiplied by the shape of the zones, which carries the strength; then the small bitmap is stretched onto the canvas the page shows, which has
		 * the device's own resolution, so the compositor has nothing to filter on the frames of the page in between. The stretch (bilinear) is the softening.
		 */
		const drawHaze = () => {
			if (!hazeOn || !hazeFrame || !hazeCtx || !hazeSmall || !hazeSmallCtx || !hazeShapeImage || !density) return;
			lastHazeAt = performance.now();
			const ctx = hazeSmallCtx;
			const {bounds, bw, bh, vw, vh} = hazeFrame;
			// The colour of the ink follows the scope the field is in (an ink panel is light); one read of the style per picture of the haze.
			inkColour = readColour(getComputedStyle(root).color) ?? inkColour;
			const kx = bw / bounds.width;
			const ky = bh / bounds.height;
			ctx.globalCompositeOperation = "source-over";
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, bw, bh);
			// Field px to bitmap px: the bitmap is the box of the zones.
			ctx.setTransform(kx, 0, 0, ky, -bounds.x * kx, -bounds.y * ky);
			ctx.font = cellFont;
			ctx.fillStyle = `rgb(${inkColour[0]}, ${inkColour[1]}, ${inkColour[2]})`;
			ctx.textAlign = "left";
			ctx.textBaseline = cellBaseline > 0 ? "alphabetic" : "middle";
			const left = (lastWidth - cols * cellW) / 2;
			const firstCol = Math.max(0, Math.floor((bounds.x - left) / cellW));
			const endCol = Math.min(cols, Math.ceil((bounds.x + bounds.width - left) / cellW));
			const firstRow = Math.max(0, Math.floor(bounds.y / cellH));
			const endRow = Math.min(rows, Math.ceil((bounds.y + bounds.height) / cellH));
			for (let row = firstRow; row < endRow; row++) {
				const line = glyphHazeLine(density, cols, row, firstCol, endCol, characters);
				if (!line.trim()) continue;
				ctx.fillText(line, left + firstCol * cellW, row * cellH + (cellBaseline > 0 ? cellBaseline : cellH / 2));
			}
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.globalCompositeOperation = "destination-in";
			ctx.drawImage(hazeShapeImage, 0, 0, bw, bh);
			ctx.globalCompositeOperation = "source-over";
			// One picture on the canvas of the page: this is the single `drawImage` on it (tests count the writes by it).
			hazeCtx.clearRect(0, 0, vw, vh);
			hazeCtx.drawImage(hazeSmall, 0, 0, vw, vh);
		};
		const clearQuiet = () => {
			quietGeneration++;
			window.clearTimeout(quietTimer);
			if (quietMapUrl) URL.revokeObjectURL(quietMapUrl);
			quietMapUrl = null;
			setHaze(false);
			cover([]);
			root.style.removeProperty("--glyph-quiet-mask");
			delete root.dataset.quiet;
			delete root.dataset.quietZones;
			quietCells = null;
			quietSignature = "";
		};
		const clear = (state = "idle") => {
			detach();
			resetTouch();
			clearQuiet();
			smokeLayout = null;
			smokeState = null;
			smokePaint = null;
			smokeBuffer = null;
			if (smokeCanvas) {
				smokeCanvas.width = 0;
				smokeCanvas.height = 0;
			}
			written = "";
			pre.textContent = "";
			root.dataset.state = state;
			delete root.dataset.cols;
			delete root.dataset.rows;
			delete root.dataset.corners;
			delete root.dataset.loop;
			delete root.dataset.pointer;
			grid = null;
			live = null;
			mask = null;
			flowing = false;
		};
		const touchState = (): GlyphTouch | null => {
			const active = lens.strength > 0.001 || ripples.length > 0;
			return active ? {cellW, cellH, lens: lens.strength > 0.001 ? lens : null, ripples, quiet: quietCells} : null;
		};
		/**
		 * The picture for the state the page is in: a flow frame at `clock` when the loop is wanted (held or running), the still field otherwise, and the touch on top.
		 * The characters are thinned by the zones (`quietCells`); the density the text functions hand out before the zones is what the haze is drawn from, asked for
		 * only when the haze is due (at most every GLYPH_HAZE_PERIOD ms while the loop flows, every picture otherwise) so that a tick costs the page nothing it does not use.
		 */
		/** A frame of the smoke at `clock` (the still smoke when the loop is not wanted), with the rings and the path of the mouse, drawn on its canvas. */
		const paintSmoke = () => {
			if (!smokeLayout || !smokeState || !smokePaint || !smokeBuffer) return;
			smokeLayout.share = quietCells;
			smokeLayout.haze = smokeHaze;
			smokeLayout.hazeLevel = smokeHazeLevel;
			// The zone level of the faint smoke: the shapes keep their linear ramp up to it, so the copy keeps its contrast at any `--glyph-opacity`.
			smokePaint.linearTo = Math.floor(smokeHazeLevel * SMOKE_LEVELS);
			const touch = ripples.length || trail.length ? {ripples, trail} : null;
			const motion = wantsLoop ? {dt: smokeDt, wind: smokeWindAt, reveal: clock} : {dt: smokeDt};
			smokeFill(smokeLayout, wantsLoop ? clock : 0, touch, smokeState, motion);
			smokeDt = 0;
			trail = [];
			const now = performance.now();
			if (now - smokeInkAt > 1000) {
				smokeInkAt = now;
				smokeInk = readColour(getComputedStyle(root).color) ?? smokeInk;
				// The tint is the colour of the canvas (`--glyph-tint`, the ink when unset): a tint equal to the ink is no tint.
				const tint = smokeCanvas ? readColour(getComputedStyle(smokeCanvas).color) : null;
				smokeTint = tint && tint.some((value, i) => Math.abs(value - smokeInk[i]!) > 1) ? tint : null;
			}
			// Strokes follow the wind: the step of its line at this moment (the still frame has the wind of time 0).
			if (mark === "strokes") smokePaint.step = smokeStrokeStep(smokeWindLine(wantsLoop ? clock : 0, seed));
			smokeMasks = smokeAtlas(smokePaint, smokeMasks);
			const ctx = smokeCanvas?.getContext("2d");
			if (ctx && smokeMasks) drawSmoke(ctx, smokeState, smokePaint, smokeMasks, smokeBuffer, smokeInk, smokeTint);
		};
		const paint = () => {
			if (!grid || !mask) return;
			if (smoke) return paintSmoke();
			const touch = touchState();
			const due = hazeOn && !!hazeFrame && (!flowing || performance.now() - lastHazeAt >= GLYPH_HAZE_PERIOD);
			zones.share = quietCells;
			zones.density = due ? (density ??= new Float32Array(cols * rows)) : null;
			if (wantsLoop) {
				let source = grid;
				if (input.type === "wave") {
					live = waveFlowGrid(cols, rows, seed, clock, live ?? undefined, spread);
					source = live;
				}
				write(glyphFlowText(source, mask, cols, rows, characters, clock, seed, input.type !== "wave", touch, zones));
			} else if (touch) write(glyphTouchText(grid, mask, cols, rows, characters, touch, zones));
			else write(glyphText(grid, mask, cols, rows, characters.join(""), undefined, zones));
			if (due) drawHaze();
		};
		const stop = () => {
			if (frame) window.clearTimeout(frame);
			frame = 0;
			lastTick = 0;
		};
		/** A pointer event asks for a tick: at once if the last one is long ago, otherwise when the period is over (never more than 22 ticks a second). */
		const wake = () => {
			if (frame || !alive || !grid || !(flowing || listening)) return;
			frame = window.setTimeout(tick, Math.max(0, 1000 / LOOP_FPS - (performance.now() - lastRun)));
		};

		// ---- The pointer: one read of the box per tick that has something to do, before the text is written (so the layout is clean) ----
		const resetTouch = () => {
			const had = lens.strength > 0 || ripples.length > 0 || (smokeState?.warm ?? 0) > 0;
			lens.strength = 0;
			ripples = [];
			trail = [];
			trailFrom = null;
			if (smokeState) {
				smokeState.heat.fill(0);
				smokeState.warm = 0;
			}
			ptr.has = false;
			ptr.dirty = false;
			ptr.tap = false;
			ptr.travelled = 0;
			return had;
		};
		/** Moves the lens and the ripples by `dt` seconds. Returns whether the touch still has something to draw or to settle. */
		const stepTouch = (dt: number, now: number): boolean => {
			if ((ptr.has && (ptr.dirty || scrolled)) || ptr.tap) {
				// The smoke is drawn from the corner of the root (the <pre> is not shown), the text from the corner of the <pre>.
				const box = (smoke ? root : pre).getBoundingClientRect();
				origin = {left: box.left, top: box.top, width: box.width, height: box.height};
				// A scroll moves the field under a still pointer: the path starts again rather than drawing the scroll.
				if (scrolled) trailFrom = null;
				scrolled = false;
			}
			let target = 0;
			let settling = false;
			if (origin && ptr.has) {
				const lx = ptr.x - origin.left;
				const ly = ptr.y - origin.top;
				if (smoke) {
					// The smoke has no lens: the mouse leaves a glowing path over the characters it passes (it only moves while the pointer does).
					const inside = lx > -40 && lx < origin.width + 40 && ly > -40 && ly < origin.height + 40;
					if (inside && trailFrom && Math.abs(lx - trailFrom.x) + Math.abs(ly - trailFrom.y) > 0.5) trail.push({x0: trailFrom.x, y0: trailFrom.y, x1: lx, y1: ly});
					trailFrom = inside ? {x: lx, y: ly} : null;
				} else if (lx > -GLYPH_LENS_RADIUS && lx < origin.width + GLYPH_LENS_RADIUS && ly > -GLYPH_LENS_RADIUS && ly < origin.height + GLYPH_LENS_RADIUS) {
					target = 1;
					if (lens.strength < 0.02) {
						lens.x = lx;
						lens.y = ly;
					} else {
						const k = 1 - Math.exp(-dt / LENS_FOLLOW);
						lens.x += (lx - lens.x) * k;
						lens.y += (ly - lens.y) * k;
					}
					if (Math.abs(lx - lens.x) + Math.abs(ly - lens.y) > 0.8) settling = true;
					// A ripple leaves the pointer after it has travelled some distance, not at every move.
					// The smoke sends rings only on a press or a tap: a ring of it is large and slow, and a mouse that only moves keeps the lens.
					if (!smoke && ptr.travelled > RIPPLE_TRAVEL && now - lastRippleAt > RIPPLE_GAP) {
						ripples.push({x: lx, y: ly, age: 0, power: Math.min(1, 0.5 + ptr.travelled / 900)});
						if (ripples.length > GLYPH_RIPPLE_LIMIT) ripples.shift();
						ptr.travelled = 0;
						lastRippleAt = now;
					}
				} else ptr.travelled = 0;
			} else trailFrom = null;
			if (ptr.tap && origin) {
				ripples.push({x: ptr.tapX - origin.left, y: ptr.tapY - origin.top, age: 0, power: ptr.tapPower});
				if (ripples.length > GLYPH_RIPPLE_LIMIT) ripples.shift();
				ptr.tap = false;
			}
			ptr.dirty = false;
			// The lens comes in quickly and goes out slowly, independent of the frame rate.
			const rate = 1 - Math.exp(-dt / (target > lens.strength ? LENS_IN : LENS_OUT));
			lens.strength += (target - lens.strength) * rate;
			if (Math.abs(target - lens.strength) < 0.004) lens.strength = target;
			if (lens.strength !== target) settling = true;
			for (const ripple of ripples) ripple.age += dt;
			ripples = ripples.filter(ripple => ripple.age < GLYPH_RIPPLE_MAX_AGE);
			// The glow of the smoke keeps the timer while it fades.
			const live = settling || ripples.length > 0 || trail.length > 0 || (smokeState?.warm ?? 0) > 0;
			if (live) root.dataset.pointer = "active";
			else if (root.dataset.pointer === "active") root.dataset.pointer = "on";
			return live;
		};
		const tick = () => {
			frame = 0;
			if (!alive || !grid) return;
			const now = performance.now();
			const dt = lastTick ? Math.min(0.1, (now - lastTick) / 1000) : 1 / LOOP_FPS;
			lastTick = now;
			lastRun = now;
			if (flowing) {
				clock += dt;
				if (smoke) {
					const wind = smokeWind(clock, seed);
					smokeWindAt.x += SMOKE_WIND_SPEED * wind.x * dt;
					smokeWindAt.y += SMOKE_WIND_SPEED * wind.y * dt;
				}
			}
			smokeDt = dt;
			const touching = listening ? stepTouch(dt, now) : false;
			// A tick that only looked (the pointer is nowhere near the field) paints nothing; the last frame of a touch that has faded is painted.
			if (flowing || touching || touched) paint();
			touched = touching;
			if (flowing || touching) {
				// The next paint is due one period after this one started, however long this one took.
				frame = window.setTimeout(tick, Math.max(0, 1000 / LOOP_FPS - (performance.now() - now)));
			} else lastTick = 0;
		};

		const onMove = (event: PointerEvent) => {
			// A touch is a tap (below), not a hover; a coarse or non-hovering pointer does not drive a lens.
			if (event.pointerType === "touch" || !fine?.matches) return;
			if (ptr.has) ptr.travelled += Math.hypot(event.clientX - ptr.x, event.clientY - ptr.y);
			ptr.x = event.clientX;
			ptr.y = event.clientY;
			ptr.has = true;
			ptr.dirty = true;
			wake();
		};
		/** A touch is a tap only when the finger lifts soon and has not travelled: a finger that starts a scroll sends nothing. */
		const touchDown = {x: 0, y: 0, at: 0, id: -1};
		const onDown = (event: PointerEvent) => {
			if (event.pointerType === "touch") {
				touchDown.x = event.clientX;
				touchDown.y = event.clientY;
				touchDown.at = performance.now();
				touchDown.id = event.pointerId;
				return;
			}
			if (!fine?.matches) return;
			// A press of the mouse sends a ripple at once, and the lens is where the pointer is.
			ptr.tapX = event.clientX;
			ptr.tapY = event.clientY;
			ptr.tapPower = 0.85;
			ptr.tap = true;
			ptr.x = event.clientX;
			ptr.y = event.clientY;
			ptr.has = true;
			ptr.dirty = true;
			wake();
		};
		const onUp = (event: PointerEvent) => {
			if (event.pointerType !== "touch" || event.pointerId !== touchDown.id) return;
			touchDown.id = -1;
			if (performance.now() - touchDown.at > 450 || Math.hypot(event.clientX - touchDown.x, event.clientY - touchDown.y) > 12) return;
			ptr.tapX = event.clientX;
			ptr.tapY = event.clientY;
			ptr.tapPower = 1;
			ptr.tap = true;
			wake();
		};
		const onCancel = () => {
			touchDown.id = -1;
		};
		const onOut = (event: PointerEvent) => {
			// The pointer left the window: the lens lets go.
			if (event.relatedTarget === null && ptr.has) {
				ptr.has = false;
				ptr.travelled = 0;
				wake();
			}
		};
		const onScroll = () => {
			scrolled = true;
			if (ptr.has && lens.strength > 0.001) wake();
		};
		const attach = () => {
			if (listening) return;
			listening = true;
			fine = window.matchMedia("(hover: hover) and (pointer: fine)");
			window.addEventListener("pointermove", onMove, {passive: true});
			window.addEventListener("pointerdown", onDown, {passive: true});
			window.addEventListener("pointerup", onUp, {passive: true});
			window.addEventListener("pointercancel", onCancel, {passive: true});
			window.addEventListener("pointerout", onOut, {passive: true});
			window.addEventListener("scroll", onScroll, {passive: true, capture: true});
		};
		const detach = () => {
			if (!listening) return;
			listening = false;
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerdown", onDown);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			window.removeEventListener("pointerout", onOut);
			window.removeEventListener("scroll", onScroll, {capture: true});
		};

		const loopWanted = () => animate === true || animate === "auto";
		const pointerWanted = () => pointer === true || pointer === "auto";
		/**
		 * Decides what the field does, from what the page says now. The loop flows when it is wanted (`animate`, on by default)
		 * and allowed (not under reduced motion, not paused, on screen, tab visible); it is held on its frame while it is paused,
		 * off screen or in a hidden tab (no frames, no timers); it is still when the loop is not wanted. The pointer is listened to
		 * (`pointer`, on by default) under the same conditions, and a timer runs for it only while the lens or a ripple
		 * has something to do. Called when anything it reads changes.
		 */
		const syncLoop = () => {
			if (!grid) {
				stop();
				detach();
				return;
			}
			const reduced = prefersReducedMotion();
			const away = isAtmosphereMotionPaused(root) || !onScreen || document.hidden;
			const nextWantsLoop = loopWanted() && !reduced;
			const wantsPointer = pointerWanted() && !reduced;
			const nextFlowing = nextWantsLoop && !away;
			let repaint = nextWantsLoop !== wantsLoop;
			wantsLoop = nextWantsLoop;
			if (!wantsLoop) {
				clock = 0;
				smokeWindAt.x = 0;
				smokeWindAt.y = 0;
			}
			root.dataset.loop = !wantsLoop ? "off" : nextFlowing ? "running" : "held";
			root.dataset.pointer = !wantsPointer ? "off" : away ? "held" : root.dataset.pointer === "active" ? "active" : "on";
			if (wantsPointer && !away) attach();
			else {
				detach();
				// The pointer lets go at once: a held frame carries no lens and no ripple.
				if (resetTouch()) repaint = true;
			}
			flowing = nextFlowing;
			if (flowing) {
				if (!frame) frame = window.setTimeout(tick, 0);
			} else if (!listening || !(lens.strength > 0 || ripples.length > 0 || (smokeState?.warm ?? 0) > 0)) stop();
			if (repaint) paint();
		};

		// ---- The quiet zones: where the copy stands on the field the characters give way to a haze (00.md 20.7) ----
		type Quiet = {
			signature: string;
			zoneCount: number;
			elements: HTMLElement[];
			cells: Float32Array | null;
			mapUrl: string | null;
			haze: HazeShape | null;
			shapeImage: HTMLCanvasElement | null;
			alpha: number;
			mode: "off" | "masked" | "thinned";
			/** The `smoke` look: how much faint smoke stays per cell (no haze canvas: the smoke itself goes faint under the copy). */
			smokeHaze?: Float32Array | null;
		};
		/**
		 * What the haze looks like, read from the CSS of the root. The strength: the opacity of ink of a haze character before it is softened, absolutely. The default and the ceiling
		 * are the surface's (the CSS says them per surface), a product's `--glyph-haze-opacity` wins up to the ceiling, and a field that is itself fainter than that is not made brighter by
		 * its haze. The softening (`--glyph-haze-blur`): the size in CSS px of a texel of the bitmap the characters are drawn on. The haze is a canvas outside the opacity group of
		 * the field, with the strength in its pixels.
		 */
		const quietLook = () => {
			const css = getComputedStyle(root);
			const parsed = parseFloat(css.opacity);
			const opacity = Number.isFinite(parsed) ? parsed : 0.5;
			const read = (name: string, fallback: number) => {
				const value = parseFloat(css.getPropertyValue(name));
				return Number.isFinite(value) ? value : fallback;
			};
			return {
				alpha: glyphQuietLevel(opacity, read("--glyph-haze-opacity", read("--glyph-haze-default", GLYPH_HAZE_ALPHA)), read("--glyph-haze-limit", GLYPH_HAZE_MAX)) * opacity,
				blur: hazeBlur(read("--glyph-haze-blur", GLYPH_HAZE_BLUR)),
			};
		};
		const quietResize = new ResizeObserver(() => scheduleQuiet(100));
		const observed = new Set<Element>();
		/** The elements that ask for a zone are watched for size (a line that wraps, a font that arrives) and the stage for its own. */
		const watchElements = (elements: readonly Element[]) => {
			const next = new Set<Element>(elements);
			if (stage) next.add(stage);
			for (const element of observed) {
				if (!next.has(element)) {
					quietResize.unobserve(element);
					observed.delete(element);
				}
			}
			for (const element of next) {
				if (!observed.has(element)) {
					quietResize.observe(element);
					observed.add(element);
				}
			}
		};
		/** Measures the zones now. The signature tells whether anything moved by more than a couple of px. */
		const collectQuiet = (refind = true) => {
			// The stage is looked for again at a layout; a later look reuses it while it is in the page.
			if (refind || !stage || !stage.isConnected) stage = findStage(root);
			watchStage(stage);
			const candidates = findQuietElements(stage, root, quiet);
			watchElements(candidates);
			const {zones: rects, elements} = measureQuiet(candidates, root);
			const {alpha, blur} = quietLook();
			return {zones: rects, elements, alpha, blur, signature: quietKey(rects, alpha, blur, window.devicePixelRatio)};
		};
		/**
		 * The state for a grid of `c` by `r` cells in a field of `width` by `height` px: the share of the characters per cell (0 under the copy), the map of it, the
		 * shape of the haze over its box. Where the canvas cannot be drawn on, the characters under the copy are gone and there is no haze (`thinned`).
		 */
		const buildQuiet = async (
			collected: {zones: GlyphQuietRect[]; elements: HTMLElement[]; alpha: number; blur: number; signature: string},
			c: number,
			r: number,
			cw: number,
			ch: number,
			width: number,
			height: number
		): Promise<Quiet> => {
			const {zones: rects, elements, alpha, blur, signature} = collected;
			if (!rects.length) return {signature, zoneCount: 0, elements: [], cells: null, mapUrl: null, haze: null, shapeImage: null, alpha, mode: "off"};
			// The grid starts at the top of the field and is centred across it (the <pre> is anchored to the top: rows are added and dropped at the bottom).
			const cells = glyphQuietCells(c, r, cw, ch, rects, 0, (width - c * cw) / 2, 0);
			const mapUrl = await drawQuietMap(width, height, rects);
			if (smoke) {
				// The smoke needs no haze canvas: under the copy its characters go no stronger than the haze (`alpha`), and a `clear` zone has none.
				const faint = new Float32Array(c * r);
				const left = (width - c * cw) / 2;
				for (let row = 0; row < r; row++) {
					for (let col = 0; col < c; col++) faint[row * c + col] = glyphQuietHaze(left + (col + 0.5) * cw, (row + 0.5) * ch, rects, 1);
				}
				return {signature, zoneCount: elements.length, elements, cells, mapUrl, haze: null, shapeImage: null, alpha, mode: "masked", smokeHaze: faint};
			}
			const bounds = hazeBounds(rects, width, height);
			const drawable = !!haze.getContext("2d");
			const shape = bounds && drawable ? hazeShape(bounds, rects, blur, typeof window === "undefined" ? 1 : window.devicePixelRatio) : null;
			// The shape carries the strength in its alpha: the characters are multiplied by it.
			const shapeImage = shape ? hazeShapeCanvas(shape, alpha) : null;
			return {
				signature,
				zoneCount: elements.length,
				elements,
				cells,
				mapUrl,
				haze: shapeImage ? shape : null,
				shapeImage,
				alpha,
				mode: drawable ? "masked" : "thinned",
			};
		};
		const commitQuiet = (state: Quiet) => {
			const old = quietMapUrl;
			quietMapUrl = state.mapUrl;
			quietCells = state.cells;
			quietSignature = state.signature;
			smokeHaze = state.smokeHaze ?? null;
			smokeHazeLevel = smokePaint && smokePaint.strength > 0 ? Math.min(1, state.alpha / smokePaint.strength) : 0;
			if (state.mapUrl) root.style.setProperty("--glyph-quiet-mask", `url("${state.mapUrl}")`);
			else root.style.removeProperty("--glyph-quiet-mask");
			root.dataset.quiet = state.mode;
			if (state.zoneCount) root.dataset.quietZones = String(state.zoneCount);
			else delete root.dataset.quietZones;
			cover(state.mode === "off" ? [] : state.elements);
			// The canvas of the haze lies over the box of the zones. It is placed with `translate` from the corner of the field (its own box never moves, so a copy that
			// shifts the zone does not shift the layout) and has the device's resolution; the characters are drawn on a small bitmap of one pixel per `blur` CSS px and stretched
			// onto it; the first picture is the next one (`lastHazeAt` is long ago).
			const bitmap = state.haze;
			const context = bitmap ? haze.getContext("2d") : null;
			const small = bitmap && state.shapeImage ? document.createElement("canvas") : null;
			const smallContext = small ? small.getContext("2d") : null;
			if (bitmap && context && small && smallContext && state.shapeImage) {
				small.width = bitmap.bw;
				small.height = bitmap.bh;
				if (haze.width !== bitmap.vw) haze.width = bitmap.vw;
				if (haze.height !== bitmap.vh) haze.height = bitmap.vh;
				haze.style.width = `${bitmap.bounds.width}px`;
				haze.style.height = `${bitmap.bounds.height}px`;
				haze.style.translate = `${bitmap.bounds.x}px ${bitmap.bounds.y}px`;
				// The strength of a haze character before it is softened, absolute (the opacity of ink), and the size of a texel in CSS px: for a probe and for a test.
				haze.dataset.alpha = String(Math.round(state.alpha * 10000) / 10000);
				haze.dataset.blur = String(Math.round(bitmap.blur * 100) / 100);
				hazeFrame = bitmap;
				hazeCtx = context;
				hazeSmall = small;
				hazeSmallCtx = smallContext;
				hazeShapeImage = state.shapeImage;
				density = null;
				hazeOn = true;
				lastHazeAt = -1e9;
			} else setHaze(false);
			if (old && old !== state.mapUrl) URL.revokeObjectURL(old);
		};
		/** A later look at the zones (the copy moved, a line wrapped, a zone was added): applies the new state only if something moved, and repaints. */
		const refreshQuiet = async () => {
			quietTimer = 0;
			if (!alive || !grid || !mask || lastWidth <= 0 || lastHeight <= 0) return;
			const token = ++quietGeneration;
			const layoutToken = generation;
			const collected = collectQuiet(false);
			if (collected.signature === quietSignature) return;
			// The grid this state is drawn for. A layout that started before this look swaps its grid in only when its own awaits are over, which can
			// be after this build: a state built for the old grid must not replace the one of the new grid (the zones would sit on other cells, for good,
			// since the signature of the zones is unchanged and no later look would repaint).
			const [c, r, cw, ch] = [cols, rows, cellW, cellH];
			const state = await buildQuiet(collected, c, r, cw, ch, lastWidth, lastHeight);
			// A newer look, or a new layout that came in meanwhile (it brings its own state), makes this one stale.
			if (!alive || token !== quietGeneration || layoutToken !== generation || c !== cols || r !== rows || cw !== cellW || ch !== cellH) {
				if (state.mapUrl) URL.revokeObjectURL(state.mapUrl);
				return;
			}
			commitQuiet(state);
			paint();
		};
		function scheduleQuiet(delay: number) {
			window.clearTimeout(quietTimer);
			quietTimer = window.setTimeout(() => void refreshQuiet(), delay);
		}
		// The stage is watched for a zone that is added, removed or marked later, and for the end of an entrance (a transition or an animation that
		// ends moves the copy to its place): any of them asks for a new look, which costs nothing when the zones did not move.
		const stageMutations = new MutationObserver(records => {
			for (const record of records) {
				// Text that changes inside a zone (a counter, a message that is replaced) moves the extent of the line: look again, but at most every 150 ms (a debounce would never
				// fire while the text keeps changing), and only when the text is the copy of a zone.
				if (record.type === "characterData") {
					if (!quietTimer && record.target.parentElement?.closest(`[${COVERED_ATTRIBUTE}]`)) scheduleQuiet(150);
					continue;
				}
				if (record.type === "attributes") return scheduleQuiet(60);
				for (const node of [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]) {
					if (node.nodeType !== 1) continue;
					const element = node as Element;
					try {
						if (element.matches(quietSelector) || element.querySelector(quietSelector)) return scheduleQuiet(60);
					} catch {
						// A selector that does not parse is not asked again.
					}
				}
			}
		});
		const onStageEnd = () => scheduleQuiet(150);
		let watchedStage: HTMLElement | null = null;
		const watchStage = (next: HTMLElement) => {
			if (watchedStage === next) return;
			if (watchedStage) {
				stageMutations.disconnect();
				watchedStage.removeEventListener("transitionend", onStageEnd);
				watchedStage.removeEventListener("animationend", onStageEnd);
			}
			watchedStage = next;
			stageMutations.observe(next, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [QUIET_ATTRIBUTE]});
			next.addEventListener("transitionend", onStageEnd);
			next.addEventListener("animationend", onStageEnd);
		};

		/**
		 * Lays the field out for a box of `width` by `height` px. Nothing moves when only the height changes: the <pre> is anchored to the top of the field, so rows are
		 * added and dropped at the bottom, and a change that does not add or drop a row or a column (the box of a hero that gets 18 px taller, a window a few px wider) does
		 * not lay out at all, it only looks at the zones again. A layout that does run writes the new text in one go, with the grid, the mask and the zones swapped in together.
		 * `force` is a layout for a reason other than the size (the direction).
		 */
		const layout = async (width: number, height: number, force = false) => {
			const token = ++generation;
			lastWidth = width;
			lastHeight = height;
			if (width <= 0 || height <= 0) {
				stop();
				clear();
				return;
			}
			// A field that keeps room for copy is dropped on a container too narrow for that: nothing is computed.
			if (hideBelow > 0 && width < hideBelow && copyPlacements.includes(placement)) {
				stop();
				clear("hidden");
				return;
			}
			// A field that is not displayed (print, forced colours: `display: none`) reports a zero size, and the branch above clears it.
			const font = getComputedStyle(pre);
			try {
				await document.fonts.load(`${font.fontWeight} ${font.fontSize} ${font.fontFamily}`, "0@#");
				// The serif of the letters and of the figures has to be there before the masks are drawn from it.
				if (smoke && mark === "letters") await document.fonts.load(`500 ${(parseFloat(font.fontSize) || 12) * LETTER_SCALE}px ${displayFamily(root)}`, smokeLetters);
				if (smoke && mark === "digits") await document.fonts.load(`500 ${(parseFloat(font.fontSize) || 12) * DIGIT_SCALE}px ${displayFamily(root)}`, smokeDigits);
			} catch {
				// A missing face falls back to the next monospace of the stack; the cell is measured below.
			}
			if (!alive || token !== generation) return;
			const measured = measureCell(pre, measure);
			const cell = smoke && mark !== "glyphs" ? markCell(mark, measured, root, measure, smokeScale(width, height, window.devicePixelRatio || 1)) : measured;
			const nextCols = Math.max(1, Math.min(MAX_COLS, Math.floor(width / cell.cellW)));
			const nextRows = Math.max(1, Math.min(MAX_ROWS, Math.floor(height / cell.cellH)));
			if (!force && grid && mask && root.dataset.state === "ready" && nextCols === cols && nextRows === rows && cell.cellW === cellW && cell.cellH === cellH) {
				scheduleQuiet(0);
				return;
			}
			const next = smoke
				? new Float32Array(0)
				: input.type === "wave"
					? waveGrid(nextCols, nextRows, seed, 0, undefined, spread)
					: await sampleGrid(
							input,
							nextCols,
							nextRows,
							getComputedStyle(root).getPropertyValue("--a00-font-display").trim() || "Georgia, serif",
							() => !alive || token !== generation,
							image => {
								loading = image;
							}
						).catch(() => null);
			if (!alive || token !== generation) return;
			if (!next) {
				clear();
				return;
			}
			const nextBase = placementMask(placement, nextCols, nextRows, width, getComputedStyle(root).direction === "rtl");
			// The corners where the marks of the parent sit stay clear: the box of the <pre> is the field's box within a cell.
			const keep =
				corners === false
					? noCorners
					: corners === "auto"
						? detectCorners(root)
						: allCorners;
			const radius = typeof corners === "number" ? corners : CORNER_RADIUS;
			clearCorners(nextBase, nextCols, nextRows, cell.cellW, cell.cellH, keep, radius);
			// The quiet zones of the copy are worked out before the first picture is written, so no character is ever seen at full strength behind it.
			// (The state is drawn for this grid: it is swapped in below, all at once, with the grid.)
			const quietState = await buildQuiet(collectQuiet(), nextCols, nextRows, cell.cellW, cell.cellH, width, height);
			if (!alive || token !== generation) {
				if (quietState.mapUrl) URL.revokeObjectURL(quietState.mapUrl);
				return;
			}
			cols = nextCols;
			rows = nextRows;
			cellW = cell.cellW;
			cellH = cell.cellH;
			cellFont = cell.font;
			cellBaseline = cell.baseline;
			grid = next;
			mask = nextBase;
			if (smoke) layoutSmoke(width, height);
			commitQuiet(quietState);
			const names = (["tl", "tr", "bl", "br"] as const).filter(name => keep[name]);
			if (names.length) root.dataset.corners = names.join(" ");
			else delete root.dataset.corners;
			root.dataset.state = "ready";
			root.dataset.cols = String(cols);
			root.dataset.rows = String(rows);
			scrolled = true;
			// A new layout keeps the loop where it was: frame `clock` when it flows, the still picture otherwise.
			wantsLoop = loopWanted() && !prefersReducedMotion();
			paint();
			syncLoop();
		};

		/**
		 * The canvas of the smoke for a box of `width` by `height` px: the device's resolution (lowered on a very large box), a buffer of its pixels, the layout of
		 * the grid (centred across, from the top, like the <pre>) and the strength: `--glyph-opacity` where the product sets it, the surface's `--glyph-smoke-strength` otherwise,
		 * never above 0.65.
		 */
		function layoutSmoke(width: number, height: number) {
			const scale = smokeScale(width, height, window.devicePixelRatio || 1);
			const w = Math.max(1, Math.round(width * scale));
			const h = Math.max(1, Math.round(height * scale));
			if (smokeCanvas!.width !== w) smokeCanvas!.width = w;
			if (smokeCanvas!.height !== h) smokeCanvas!.height = h;
			const ctx = smokeCanvas!.getContext("2d");
			smokeBuffer = ctx ? {image: ctx.createImageData(w, h)} : null;
			const css = getComputedStyle(root!);
			const asked = parseFloat(css.getPropertyValue("--glyph-opacity"));
			const surface = parseFloat(css.getPropertyValue("--glyph-smoke-strength"));
			const strength = Math.max(0, Math.min(0.65, Number.isFinite(asked) ? asked : Number.isFinite(surface) ? surface : SMOKE_STRENGTH));
			const originX = (width - cols * cellW) / 2;
			const markLook = smokeMarkLook(mark);
			// The code font touches nothing of the engine's defaults: the layout and the paint are exactly what they were.
			if (mark === "glyphs") {
				smokeLayout = {cols, rows, cellW, cellH, originX, seed, mask: mask!, glyphs: smokeGlyphs};
				smokePaint = {cols, rows, cellW, cellH, originX, font: cellFont, baseline: cellBaseline, strength, scale, glyphs: smokeGlyphs};
			} else {
				smokeLayout = {cols, rows, cellW, cellH, originX, seed, mask: mask!, glyphs: markLook.glyphs, pair: markLook.pair, grain: markLook.grain};
				smokePaint = {cols, rows, cellW, cellH, originX, font: cellFont, baseline: cellBaseline, strength, scale, glyphs: markLook.glyphs, marks: mark};
			}
			smokeState = smokeFrame(smokeLayout);
			smokeInkAt = -1e9;
		}
		const observer = new ResizeObserver(entries => {
			const box = entries[entries.length - 1]?.contentRect;
			if (!box) return;
			window.clearTimeout(resizeTimer);
			// The first size comes at once, later ones after the resize settles.
			if (first || box.width <= 0 || box.height <= 0) {
				first = false;
				void layout(box.width, box.height);
				return;
			}
			resizeTimer = window.setTimeout(() => void layout(box.width, box.height), 140);
		});
		observer.observe(root);
		// A changed direction asks for a new layout (`start` and `end` mirror).
		const directed = new Set<Element>([document.documentElement]);
		const holder = root.closest("[dir]");
		if (holder) directed.add(holder);
		const layoutKey = () => getComputedStyle(root).direction;
		let key = layoutKey();
		const directionWatch = new MutationObserver(() => {
			const next = layoutKey();
			if (next === key) return;
			key = next;
			if (lastWidth <= 0 || lastHeight <= 0) return;
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(() => void layout(lastWidth, lastHeight, true), 60);
		});
		for (const element of directed) directionWatch.observe(element, {attributes: true, attributeFilter: ["dir"]});
		const visibility = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
			onScreen = entries.some(entry => entry.isIntersecting);
			syncLoop();
			// The copy may have moved while the field was away (a reveal, an image that arrived above it): one look when it comes back.
			if (onScreen && grid) scheduleQuiet(0);
		});
		visibility?.observe(root);
		const onFonts = () => scheduleQuiet(120);
		document.fonts?.addEventListener?.("loadingdone", onFonts);
		const onHidden = () => syncLoop();
		document.addEventListener("visibilitychange", onHidden);
		// The global pause and reduced motion: anything that changes what the field may do.
		const unwatch = watchAtmosphereMotion(root, syncLoop);
		return () => {
			alive = false;
			stop();
			detach();
			window.clearTimeout(resizeTimer);
			observer.disconnect();
			directionWatch.disconnect();
			visibility?.disconnect();
			document.removeEventListener("visibilitychange", onHidden);
			document.fonts?.removeEventListener?.("loadingdone", onFonts);
			quietResize.disconnect();
			stageMutations.disconnect();
			watchedStage?.removeEventListener("transitionend", onStageEnd);
			watchedStage?.removeEventListener("animationend", onStageEnd);
			clearQuiet();
			unwatch();
			if (loading) {
				loading.onload = null;
				loading.onerror = null;
			}
			delete root.dataset.state;
			delete root.dataset.cols;
			delete root.dataset.rows;
			delete root.dataset.corners;
			delete root.dataset.loop;
			delete root.dataset.pointer;
		};
	}, [sourceKey, placement, hideBelow, corners, animate, pointer, quiet, ramp, size, smoke, marks]);
	const inline: CSSProperties & {"--glyph-size"?: string} = {...style};
	if (size !== undefined && Number.isFinite(size)) inline["--glyph-size"] = `${Math.max(6, Math.min(40, size))}px`;
	// The haze is the root's next sibling, not its child: the root has the opacity of the field, and a canvas that changes inside an opacity group makes the
	// compositor redraw the whole group (the size of the panel) on every frame of the page (measured: +2 ms of every frame in a software compositor); outside it the same canvas costs nothing.
	return (
		<>
			<div
				{...props}
				ref={rootRef}
				aria-hidden="true"
				data-slot="glyph-field"
				data-placement={placement}
				data-look={smoke ? "smoke" : "ramp"}
				data-marks={smoke && marks !== "glyphs" ? marks : undefined}
				data-animate={animate === true ? "" : animate === "auto" ? "auto" : undefined}
				className={cn(styles.root, className)}
				style={inline}
			>
				<pre ref={preRef} className={styles.field} />
				{smoke && <canvas ref={smokeRef} className={styles.smoke} />}
			</div>
			<div className={styles.haze} data-slot="glyph-haze" aria-hidden="true">
				<canvas ref={hazeRef} className={styles.hazeCanvas} />
			</div>
		</>
	);
}
