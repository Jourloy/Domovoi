/**
 * The hand of the graffiti tag (`index.tsx`): a small alphabet of strokes, with no DOM and no React. A letter is a few strokes drawn the way a
 * fast tag is drawn, not a font: a stroke is a run of points of a box that is one unit tall (y runs down, 0 is the top of a capital, 1 is the
 * baseline; x runs right from 0) and is either a polyline (a straight stroke, a corner) or a smooth curve through its points (Catmull-Rom).
 * Letters that reach above the cap (the breve of «Й») or below the baseline (the feet of «Д» and «Ц») use y below 0 and above 1.
 *
 * Only the capitals the product needs are drawn, Cyrillic and an exclamation mark; a character that is not here is skipped by the layout.
 */
export type GraffitiStroke = {
	/** x0, y0, x1, y1, ... in the unit box of a letter. */
	readonly points: readonly number[];
	/** A smooth curve through the points; otherwise a polyline with corners. */
	readonly smooth: boolean;
};

export type GraffitiGlyph = {
	/** The advance of the letter, in units of its height. */
	readonly width: number;
	readonly strokes: readonly GraffitiStroke[];
};

/** A straight stroke through the points. */
const line = (...points: number[]): GraffitiStroke => ({points, smooth: false});
/** A curve through the points. */
const curve = (...points: number[]): GraffitiStroke => ({points, smooth: true});

export const GRAFFITI_GLYPHS: Readonly<Record<string, GraffitiGlyph>> = {
	А: {width: 1, strokes: [line(0.02, 1, 0.5, 0, 0.98, 1), line(0.22, 0.64, 0.8, 0.62)]},
	Б: {
		width: 0.92,
		strokes: [
			line(0.92, 0.02, 0.1, 0, 0.1, 1),
			curve(0.1, 0.52, 0.55, 0.4, 0.94, 0.62, 0.9, 0.88, 0.5, 1, 0.1, 0.98),
		],
	},
	В: {
		width: 0.95,
		strokes: [
			line(0.1, 1, 0.1, 0),
			curve(0.1, 0, 0.62, -0.03, 0.94, 0.2, 0.62, 0.47, 0.12, 0.5, 0.72, 0.52, 1, 0.76, 0.62, 0.99, 0.1, 1),
		],
	},
	Г: {width: 0.85, strokes: [line(0.92, 0, 0.1, 0.02, 0.1, 1)]},
	Д: {
		width: 1.08,
		strokes: [line(0.3, 0, 0.96, 0.02, 0.96, 1), line(0.3, 0, 0.12, 1), line(-0.04, 1, 1.08, 1, 1.08, 1.22), line(-0.04, 1, -0.06, 1.22)],
	},
	Е: {width: 0.88, strokes: [line(0.92, 0, 0.1, 0.02, 0.1, 1, 0.92, 0.98), line(0.1, 0.5, 0.72, 0.5)]},
	Ж: {
		width: 1.18,
		strokes: [line(0.58, 0, 0.58, 1), line(0.06, 0, 0.58, 0.5, 0.06, 1), line(1.1, 0, 0.58, 0.5, 1.1, 1)],
	},
	З: {
		width: 0.9,
		strokes: [curve(0.1, 0.12, 0.5, -0.02, 0.88, 0.12, 0.78, 0.38, 0.4, 0.5, 0.96, 0.62, 0.9, 0.88, 0.5, 1, 0.08, 0.88)],
	},
	И: {width: 1, strokes: [line(0.08, 0, 0.08, 1, 0.92, 0, 0.92, 1)]},
	Й: {
		width: 1,
		strokes: [line(0.08, 0, 0.08, 1, 0.92, 0, 0.92, 1), curve(0.26, -0.3, 0.5, -0.12, 0.76, -0.3)],
	},
	К: {width: 0.95, strokes: [line(0.1, 0, 0.1, 1), line(0.92, 0, 0.12, 0.56, 0.94, 1)]},
	Л: {width: 1, strokes: [line(0.04, 1, 0.38, 0, 0.94, 0.02, 0.94, 1)]},
	М: {width: 1.12, strokes: [line(0.05, 1, 0.07, 0, 0.56, 0.72, 1.04, 0, 1.04, 1)]},
	Н: {width: 0.95, strokes: [line(0.1, 0, 0.1, 1), line(0.1, 0.5, 0.92, 0.5), line(0.92, 0, 0.92, 1)]},
	О: {
		width: 1,
		strokes: [curve(0.52, 0, 0.12, 0.18, 0.02, 0.58, 0.2, 0.94, 0.6, 1.02, 0.92, 0.76, 0.98, 0.34, 0.66, 0.02, 0.36, 0.1)],
	},
	П: {width: 0.95, strokes: [line(0.1, 1, 0.1, 0.02, 0.92, 0, 0.92, 1)]},
	Р: {
		width: 0.9,
		strokes: [line(0.1, 1, 0.1, 0), curve(0.1, 0, 0.66, -0.03, 0.96, 0.22, 0.62, 0.46, 0.1, 0.5)],
	},
	С: {
		width: 0.95,
		strokes: [curve(0.92, 0.14, 0.55, -0.03, 0.12, 0.15, 0.06, 0.55, 0.3, 0.95, 0.66, 1.03, 0.94, 0.88)],
	},
	Т: {width: 1, strokes: [line(-0.02, 0.03, 1.04, 0), line(0.5, 0, 0.53, 1)]},
	У: {width: 1, strokes: [line(0.06, 0, 0.5, 0.66), line(0.96, 0, 0.46, 0.94, 0.18, 1.26)]},
	Ф: {
		width: 1.05,
		strokes: [
			line(0.52, -0.12, 0.52, 1.12),
			curve(0.52, 0.2, 0.1, 0.2, 0.04, 0.5, 0.28, 0.76, 0.52, 0.76, 0.82, 0.78, 0.98, 0.5, 0.76, 0.22, 0.52, 0.2),
		],
	},
	Х: {width: 1, strokes: [line(0.06, 0, 0.94, 1), line(0.94, 0, 0.06, 1)]},
	Ц: {
		width: 1.08,
		strokes: [line(0.1, 0, 0.1, 1, 0.9, 1, 0.9, 0), line(0.9, 1, 1.02, 1.24)],
	},
	Ч: {width: 0.95, strokes: [line(0.1, 0, 0.12, 0.4, 0.5, 0.56, 0.92, 0.5), line(0.92, 0, 0.92, 1)]},
	Ш: {width: 1.15, strokes: [line(0.08, 0, 0.08, 1, 1.04, 1, 1.04, 0), line(0.56, 0, 0.56, 1)]},
	Ы: {
		width: 1.15,
		strokes: [
			line(0.06, 0, 0.06, 1),
			curve(0.06, 0.42, 0.5, 0.36, 0.72, 0.6, 0.52, 0.9, 0.06, 1),
			line(1.02, 0, 1.02, 1),
		],
	},
	Ь: {
		width: 0.9,
		strokes: [line(0.08, 0, 0.08, 1), curve(0.08, 0.44, 0.55, 0.38, 0.82, 0.62, 0.55, 0.92, 0.08, 1)],
	},
	Э: {
		width: 0.9,
		strokes: [
			curve(0.1, 0.1, 0.5, -0.02, 0.9, 0.15, 0.92, 0.5, 0.88, 0.85, 0.5, 1.02, 0.08, 0.88),
			line(0.38, 0.5, 0.92, 0.5),
		],
	},
	Ю: {
		width: 1.2,
		strokes: [
			line(0.08, 0, 0.08, 1),
			line(0.08, 0.5, 0.34, 0.5),
			curve(0.74, 0, 0.42, 0.1, 0.38, 0.5, 0.48, 0.9, 0.74, 1, 1, 0.8, 1.02, 0.4, 0.88, 0.08, 0.74, 0),
		],
	},
	Я: {
		width: 0.92,
		strokes: [
			line(0.9, 1, 0.9, 0),
			curve(0.9, 0, 0.36, -0.03, 0.08, 0.22, 0.4, 0.46, 0.9, 0.5),
			line(0.4, 0.5, 0.06, 1),
		],
	},
	"!": {width: 0.4, strokes: [line(0.2, 0, 0.22, 0.7), line(0.22, 0.94, 0.22, 1)]},
};

/** The advance of a space, in units of the letter height. */
export const GRAFFITI_SPACE = 0.55;
