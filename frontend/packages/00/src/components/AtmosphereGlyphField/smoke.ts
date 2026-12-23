import {SMOKE_LEVELS, smokeGlyphs, type SmokeFrame} from "../../glyph-smoke";
import {SMOKE_STROKE_ANGLES, smokeMarkGain, smokeMarkMasks, type SmokeMarks, type SmokeMaskKind} from "../../glyph-smoke-marks";

/** Canvas pixels the smoke may take at most: a 1440 by 900 hero at a device ratio of 2 is drawn at about 1.5 instead of 2. */
const SMOKE_MAX_PIXELS = 3_000_000;

/** The scale of the canvas for a box of `width` by `height` CSS px: the device ratio, lowered where the canvas would be too large. */
export function smokeScale(width: number, height: number, ratio: number): number {
	const area = Math.max(1, width * height);
	return Math.max(1, Math.min(ratio || 1, Math.sqrt(SMOKE_MAX_PIXELS / area)));
}

/**
 * How a frame is drawn: the cell, the font of the field and where its baseline stands in a line, the strength (the alpha of level `SMOKE_LEVELS`) and the scale of the canvas.
 * `marks` is what a cell holds (text by default, see `glyph-smoke-marks.ts`); `step` is the direction of the wind in steps of a half turn, which the strokes follow and the
 * caller sets for every frame.
 */
export type SmokePaint = {
	cols: number;
	rows: number;
	cellW: number;
	cellH: number;
	originX: number;
	font: string;
	baseline: number;
	strength: number;
	scale: number;
	glyphs?: string;
	marks?: SmokeMarks;
	step?: number;
	/** The strongest level of the faint smoke under the copy (see `smokeMarkGain`): up to it every variant is drawn with the linear ramp. */
	linearTo?: number;
};

/**
 * The masks of the smoke: every character drawn once with `fillText` (white, at full strength) on a canvas of whole device pixels and read back as
 * its alpha, one mask of `w` by `h` per distinct character. A frame then writes the pixels itself: for every cell that has something, its mask times
 * the alpha of its level goes into one `ImageData`, and `putImageData` puts the frame on the canvas in one call. A row of text per level was 60 ms a
 * frame on a 1440 by 900 field in a software canvas, a sprite per cell (`drawImage`) 30 ms, the masks 3 to 5.
 */
export type SmokeAtlas = {
	key: string;
	w: number;
	h: number;
	pad: number;
	masks: Uint8Array;
	index: Uint8Array;
	/** How a cell finds its mask: the text by its character alone, a shape by its level (and its shape, or the direction of the wind) too. `perLevel` masks per level, `jitter` the step a stroke is off the wind by. */
	kind: SmokeMaskKind;
	perLevel: number;
	jitter: Int8Array;
};

/** The masks for a paint, reused while the font, the cell and the scale stay the same (the colour and the strength are applied when a frame is written). */
export function smokeAtlas(paint: SmokePaint, previous: SmokeAtlas | null): SmokeAtlas | null {
	const glyphs = paint.glyphs ?? smokeGlyphs;
	const marks = paint.marks ?? "glyphs";
	// The key of the text variants has no mark in it, so a field of `glyphs` is keyed exactly as it was.
	const key = [paint.font, paint.cellW, paint.cellH, paint.baseline, paint.scale, glyphs, ...(marks === "glyphs" || marks === "letters" ? [] : [marks])].join("|");
	if (previous && previous.key === key) return previous;
	// The shapes are rasterised without a canvas, into the same layout as the masks of the text.
	const shapes = smokeMarkMasks(marks, paint.cellW, paint.cellH, paint.scale, glyphs);
	if (shapes) {
		return {key, w: shapes.w, h: shapes.h, pad: shapes.pad, masks: shapes.masks, index: new Uint8Array(0), kind: shapes.kind, perLevel: shapes.perLevel, jitter: shapes.index};
	}
	// One mask per distinct character; `index` maps a position in the string of characters to its mask.
	const unique: string[] = [];
	const index = new Uint8Array(glyphs.length);
	for (let i = 0; i < glyphs.length; i++) {
		const at = unique.indexOf(glyphs[i]!);
		index[i] = at >= 0 ? at : unique.push(glyphs[i]!) - 1;
	}
	// A pixel of air on either side: a glyph may stand a little outside its advance.
	const pad = 1;
	const w = Math.ceil(paint.cellW * paint.scale) + 2 * pad;
	const h = Math.ceil(paint.cellH * paint.scale);
	const canvas = document.createElement("canvas");
	canvas.width = w * unique.length;
	canvas.height = h;
	const ctx = canvas.getContext("2d", {willReadFrequently: true});
	if (!ctx) return null;
	ctx.font = paint.font;
	ctx.fillStyle = "#fff";
	// A figure of the ledger stands in the middle of its column (the serif's figures are proportional: a one is narrower than a zero); the letters and the code font start at the left.
	const centred = marks === "digits";
	ctx.textAlign = centred ? "center" : "left";
	ctx.textBaseline = paint.baseline > 0 ? "alphabetic" : "middle";
	const y0 = paint.baseline > 0 ? paint.baseline : paint.cellH / 2;
	for (let g = 0; g < unique.length; g++) {
		ctx.setTransform(paint.scale, 0, 0, paint.scale, g * w + pad, 0);
		ctx.fillText(unique[g]!, centred ? paint.cellW / 2 : 0, y0);
	}
	const pixels = ctx.getImageData(0, 0, canvas.width, h).data;
	const masks = new Uint8Array(w * h * unique.length);
	for (let g = 0; g < unique.length; g++) {
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) masks[g * w * h + y * w + x] = pixels[(y * canvas.width + g * w + x) * 4 + 3]!;
		}
	}
	return {key, w, h, pad, masks, index, kind: "glyph", perLevel: 1, jitter: new Int8Array(0)};
}

/** The pixels of a frame, reused while the canvas keeps its size. */
export type SmokeBuffer = {image: ImageData};

/** A colour as 0-255 channels. */
export type SmokeColour = readonly [number, number, number];

/**
 * Draws a frame of the smoke: for every cell that has something, the mask of its character times the alpha of its level, written into the
 * buffer (the brighter one wins where two masks touch), then one `putImageData`. A cell is drawn in the ink, or, where the touch lit it and the
 * field has a `tint`, in the ink mixed toward the tint by the cell's share of the touch (`frame.tint`).
 */
export function drawSmoke(
	ctx: CanvasRenderingContext2D,
	frame: SmokeFrame,
	paint: SmokePaint,
	atlas: SmokeAtlas,
	buffer: SmokeBuffer,
	rgb: SmokeColour,
	tint: SmokeColour | null = null
) {
	const {cols, rows, cellW, cellH, originX, scale} = paint;
	const {w, h, pad, masks, index, kind, perLevel, jitter} = atlas;
	const {image} = buffer;
	const width = image.width;
	const height = image.height;
	const data = image.data;
	// The alpha is cleared every frame; the colour of a pixel is written with its alpha (a pixel without alpha shows nothing, whatever its colour).
	for (let p = 3; p < data.length; p += 4) data[p] = 0;
	// Level to a multiplier of a mask byte: alpha = mask × strength × level / levels.
	const gain = new Float32Array(SMOKE_LEVELS + 1);
	const marks = paint.marks ?? "glyphs";
	for (let level = 1; level <= SMOKE_LEVELS; level++) {
		// The text of the code font keeps its linear ramp exactly (its pixels never changed); every other variant has a curve of its own.
		const curve = smokeMarkGain(marks, level, paint.linearTo);
		gain[level] = curve === null ? (Math.min(1, paint.strength) * level) / SMOKE_LEVELS : Math.min(1, paint.strength) * curve;
	}
	const step = paint.step ?? 0;
	const size = w * h;
	for (let row = 0; row < rows; row++) {
		const top = Math.round(row * cellH * scale);
		const yEnd = Math.min(h, height - top);
		for (let col = 0, i = row * cols; col < cols; col++, i++) {
			const level = frame.level[i]!;
			if (!level) continue;
			const k = gain[level]!;
			const share = tint ? frame.tint[i]! / 255 : 0;
			const r = share ? rgb[0] + (tint![0] - rgb[0]) * share : rgb[0];
			const g = share ? rgb[1] + (tint![1] - rgb[1]) * share : rgb[1];
			const b = share ? rgb[2] + (tint![2] - rgb[2]) * share : rgb[2];
			const left = Math.round((originX + col * cellW) * scale) - pad;
			const xFrom = Math.max(0, -left);
			const xEnd = Math.min(w, width - left);
			// The mask of the cell: its character; or its level, then its shape or the direction of the wind (a stroke may be a step off it).
			const mark = frame.glyph[i]!;
			const base =
				(kind === "glyph"
					? index[mark]!
					: kind === "level"
						? level - 1
						: kind === "shape"
							? (level - 1) * perLevel + jitter[mark]!
							: (level - 1) * perLevel + ((step + jitter[mark]! + SMOKE_STROKE_ANGLES) % SMOKE_STROKE_ANGLES)) * size;
			for (let y = 0; y < yEnd; y++) {
				let m = base + y * w + xFrom;
				let p = ((top + y) * width + left + xFrom) * 4 + 3;
				for (let x = xFrom; x < xEnd; x++, m++, p += 4) {
					const a = masks[m]!;
					if (!a) continue;
					const v = a * k;
					if (v > data[p]!) {
						data[p] = v;
						data[p - 3] = r;
						data[p - 2] = g;
						data[p - 1] = b;
					}
				}
			}
		}
	}
	ctx.putImageData(image, 0, 0);
}
