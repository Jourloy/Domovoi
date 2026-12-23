/**
 * The liquid effect of the status screen, in SVG only. A glyph (or two glyphs, mid-morph) sits in a `<g>` and
 * that group wears an SVG filter: a Gaussian blur, an alpha threshold that welds the blurred shape back into
 * solid ink, and a hair of blur on top to soften the edge. The filter is an SVG filter on SVG content, never
 * a CSS `filter` on an HTML element: WebKit paints neither the animated reference filter nor the nested CSS
 * blurs of the HTML version and the letter simply vanishes for the length of the morph.
 *
 * Everything that changes during a morph or a melt is one number, the envelope `b` in 0..1 (0: crisp text,
 * 1: fully melted). `setLiquid` turns it into the three filter attributes; with `b = 0` the filter is the
 * identity, so the first and the last frame of an effect are the resting letter.
 */

/** Blur at the peak of the envelope, in em of the word: the middle of a morph reads as one melted shape. */
export const LIQUID_BLUR = 0.075;
/** Slope of the alpha threshold at the peak: coverage over `LIQUID_THRESHOLD` becomes solid ink. */
const LIQUID_SLOPE = 14;
const LIQUID_THRESHOLD = 0.3;
/** Soft edge after the threshold, in px at the peak. */
const LIQUID_SMOOTH = 0.7;

export const SVG_NS = "http://www.w3.org/2000/svg";

/** The three primitives of the liquid filter, in order: blur, threshold, edge. */
export type LiquidParts = {
	blur: SVGFEGaussianBlurElement;
	matrix: SVGFEColorMatrixElement;
	smooth: SVGFEGaussianBlurElement;
};

/** Reads the primitives of a filter built by `liquidFilter` or rendered by the morph. */
export function liquidParts(filter: Element | null): LiquidParts | null {
	if (!filter) return null;
	const [blur, matrix, smooth] = Array.from(filter.children);
	if (!blur || !matrix || !smooth) return null;
	return {
		blur: blur as SVGFEGaussianBlurElement,
		matrix: matrix as SVGFEColorMatrixElement,
		smooth: smooth as SVGFEGaussianBlurElement,
	};
}

/**
 * Sets the filter for the envelope `b`; `size` is the font size of the word in px. `erode` (0..1) raises the
 * threshold on top: the melted shape shrinks to its thickest core and goes out, with no grey ghost left
 * (the exit uses it to let a letter evaporate into its blob).
 */
export function setLiquid(parts: LiquidParts, b: number, size: number, erode = 0) {
	const k = 1 + (LIQUID_SLOPE - 1) * b;
	const threshold = 0.5 - (0.5 - LIQUID_THRESHOLD) * b + erode * 0.62;
	parts.blur.setAttribute("stdDeviation", (LIQUID_BLUR * size * b).toFixed(3));
	// Alpha only: A' = k (A - threshold) + .5; the colour rows are the identity, so ink stays ink.
	parts.matrix.setAttribute(
		"values",
		`1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 ${k.toFixed(3)} ${(0.5 - k * threshold).toFixed(3)}`
	);
	parts.smooth.setAttribute("stdDeviation", (LIQUID_SMOOTH * b).toFixed(3));
}

/** A cubic Bézier easing, the same maths as CSS `cubic-bezier()`. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
	const cx = 3 * x1;
	const bx = 3 * (x2 - x1) - cx;
	const ax = 1 - cx - bx;
	const cy = 3 * y1;
	const by = 3 * (y2 - y1) - cy;
	const ay = 1 - cy - by;
	const x = (t: number) => ((ax * t + bx) * t + cx) * t;
	const y = (t: number) => ((ay * t + by) * t + cy) * t;
	const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
	return (at: number) => {
		if (at <= 0) return 0;
		if (at >= 1) return 1;
		let t = at;
		for (let i = 0; i < 8; i++) {
			const error = x(t) - at;
			if (Math.abs(error) < 1e-5) return y(t);
			const slope = dx(t);
			if (Math.abs(slope) < 1e-6) break;
			t -= error / slope;
		}
		let low = 0;
		let high = 1;
		t = at;
		for (let i = 0; i < 24; i++) {
			const value = x(t);
			if (Math.abs(value - at) < 1e-5) break;
			if (at > value) low = t;
			else high = t;
			t = (high - low) / 2 + low;
		}
		return y(t);
	};
}

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
