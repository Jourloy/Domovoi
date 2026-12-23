/*
 * The pattern of AtmosphereDither: pure functions of the cell, the seed and the size. They know nothing of the DOM and no React, so a Server
 * Component, a test and the canvas of the component see the same field.
 */

export type AtmosphereDitherKind = "clouds" | "stipple";

/**
 * A dense spot of a stipple field. `x`, `y` are the centre as fractions of the width and of the height; `r` is the radius as a fraction of the
 * width. `style` is how the spot is shaded: `dither` (default, stippling that dissolves at the rim) or `halftone` (round dots that grow into the core).
 */
export type AtmosphereDitherBlob = {x: number; y: number; r: number; style?: "dither" | "halftone"};

/* ------------------------------------------------------------------------------------------------------------------ */
/* The pattern: pure functions of the cell. They know nothing of the DOM and are exported for the tests.               */
/* ------------------------------------------------------------------------------------------------------------------ */

/** The 8 x 8 Bayer matrix, thresholds in (0, 1). Built by the recursion M(2n) = [[4M, 4M + 2], [4M + 3, 4M + 1]]. */
const BAYER = (() => {
	let matrix: number[][] = [[0]];
	for (let size = 1; size < 8; size *= 2) {
		const next: number[][] = Array.from({length: size * 2}, () => new Array<number>(size * 2).fill(0));
		for (let y = 0; y < size; y += 1) {
			for (let x = 0; x < size; x += 1) {
				const base = matrix[y]![x]! * 4;
				next[y]![x] = base;
				next[y]![x + size] = base + 2;
				next[y + size]![x] = base + 3;
				next[y + size]![x + size] = base + 1;
			}
		}
		matrix = next;
	}
	return Float32Array.from(matrix.flat(), value => (value + 0.5) / 64);
})();

const bayer = (x: number, y: number) => BAYER[((y & 7) << 3) | (x & 7)]!;

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

function smoothstep(edge0: number, edge1: number, value: number) {
	const t = clamp01((value - edge0) / (edge1 - edge0));
	return t * t * (3 - 2 * t);
}

/** A hash of a lattice point, in [0, 1). */
function hash(x: number, y: number, seed: number) {
	let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/** Value noise: the hash of the four corners of the lattice square, blended with a smooth curve. */
function valueNoise(x: number, y: number, seed: number) {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const u = fx * fx * (3 - 2 * fx);
	const v = fy * fy * (3 - 2 * fy);
	const a = hash(x0, y0, seed);
	const b = hash(x0 + 1, y0, seed);
	const c = hash(x0, y0 + 1, seed);
	const d = hash(x0 + 1, y0 + 1, seed);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise: `octaves` layers of value noise, each twice as fine and half as strong; the sum is scaled back into [0, 1]. */
function fbm(x: number, y: number, seed: number, octaves: number) {
	let sum = 0;
	let weight = 0.5;
	let total = 0;
	let frequency = 1;
	for (let octave = 0; octave < octaves; octave += 1) {
		sum += weight * valueNoise(x * frequency, y * frequency, seed + octave * 101);
		total += weight;
		weight *= 0.5;
		frequency *= 2;
	}
	return sum / total;
}

/** A tone of a cell: 0 is empty, 1 the lightest, 3 the darkest. A density in [0, 1] becomes a tone through the threshold of the cell. */
const tone = (density: number, threshold: number) => Math.min(3, Math.floor(density * 3 + threshold));

/**
 * The sky: banks of cloud that are wider than tall, thick at the top and thinning to lace and then to nothing towards the bottom, so the
 * field melts into the ground below it without a soft edge. The fade is part of the pattern (the density falls with the row), not an alpha
 * ramp, so every cell stays a whole square.
 */
function paintClouds(cols: number, rows: number, seed: number): Uint8Array {
	const out = new Uint8Array(cols * rows);
	for (let y = 0; y < rows; y += 1) {
		const depth = y / rows;
		// The bias lifts the whole field at the top and sinks it at the bottom.
		const bias = 0.4 - depth * 1.0;
		for (let x = 0; x < cols; x += 1) {
			// Big banks (the first term) and smaller puffs inside them (the second); the vertical scale is half the horizontal one.
			const banks = fbm(x / 30, y / 13, seed, 4);
			const puffs = fbm(x / 13 + 31, y / 7 + 17, seed + 7, 3);
			const body = banks * 0.72 + puffs * 0.28;
			const density = smoothstep(0.36, 0.94, body + bias);
			out[y * cols + x] = tone(density, bayer(x, y));
		}
	}
	return out;
}

/** The density of the blobs at a point, in [0, 1]: the strongest blob there, with a wobbling edge. */
function blobDensity(x: number, y: number, cols: number, rows: number, blobs: readonly AtmosphereDitherBlob[], seed: number) {
	let best = 0;
	for (let index = 0; index < blobs.length; index += 1) {
		const blob = blobs[index]!;
		const radius = blob.r * cols;
		const dx = x - blob.x * cols;
		const dy = y - blob.y * rows;
		if (dx * dx + dy * dy > radius * radius * 2.4) continue;
		// The radius breathes with a slow noise, so a blob is a stain and not a disc.
		const wobble = 0.7 + 0.6 * fbm(x / 8 + index * 13, y / 8 - index * 7, seed + index, 3);
		const reach = Math.sqrt(dx * dx + dy * dy) / (radius * wobble);
		const value = 1 - smoothstep(0.2, 1, reach);
		if (value > best) best = value;
	}
	return best;
}

/** The side, in cells, of the dot grid under the blobs. */
const GRID = 4;
/** The side, in cells, of the lattice of a halftone blob. */
const HALFTONE = 6;

/**
 * The stipple: a quiet grid of single cells (every fourth cell of every fourth row) and, where the blobs are, a denser pattern that grows
 * from a few dots at the rim to a solid core. A `dither` blob is shaded with an ordered dither that is shaken a little by noise, so the rim
 * reads as stippling and not as a screen; a `halftone` blob is shaded with round dots of a lattice turned by 45 degrees whose size follows
 * the density, the way a newspaper prints a grey.
 */
function paintStipple(cols: number, rows: number, seed: number, blobs: readonly AtmosphereDitherBlob[]): Uint8Array {
	const out = new Uint8Array(cols * rows);
	const stippled = blobs.filter(blob => blob.style !== "halftone");
	const printed = blobs.filter(blob => blob.style === "halftone");
	const turn = Math.SQRT1_2;
	for (let y = 0; y < rows; y += 1) {
		for (let x = 0; x < cols; x += 1) {
			let level = 0;
			if (stippled.length > 0) {
				const density = blobDensity(x, y, cols, rows, stippled, seed);
				if (density > 0) {
					// Half ordered, half noise: the screen is still there but it no longer shows as a grid.
					const threshold = bayer(x, y) * 0.55 + hash(x, y, seed + 977) * 0.45;
					if (threshold < density) level = density > 0.55 ? 3 : 2;
					else if (threshold < density * 1.7) level = 1;
				}
			}
			if (printed.length > 0) {
				// The lattice is turned by 45 degrees: u runs along one diagonal, v along the other.
				const u = (x + y) * turn;
				const v = (y - x) * turn;
				const cu = Math.round(u / HALFTONE);
				const cv = Math.round(v / HALFTONE);
				// The centre of the dot in cells, and the density there.
				const cx = (cu - cv) * HALFTONE * turn;
				const cy = (cu + cv) * HALFTONE * turn;
				const centre = blobDensity(Math.round(cx), Math.round(cy), cols, rows, printed, seed);
				if (centre > 0.05) {
					const distance = Math.hypot(u - cu * HALFTONE, v - cv * HALFTONE);
					// The area of the dot follows the density.
					if (distance <= HALFTONE * 0.52 * Math.sqrt(centre)) {
						level = Math.max(level, centre > 0.66 ? 3 : centre > 0.33 ? 2 : 1);
					}
				}
				// The core is one solid stain, not the diamond that the lattice would leave when its dots touch.
				if (blobDensity(x, y, cols, rows, printed, seed) > 0.8) level = 3;
			}
			if (level === 0 && x % GRID === 0 && y % GRID === 0) level = 1;
			out[y * cols + x] = level;
		}
	}
	return out;
}

/** The tones of a field: one byte per cell, row by row. */
export function paintAtmosphereDither(
	kind: AtmosphereDitherKind,
	cols: number,
	rows: number,
	seed: number,
	blobs: readonly AtmosphereDitherBlob[] = []
): Uint8Array {
	return kind === "clouds" ? paintClouds(cols, rows, seed) : paintStipple(cols, rows, seed, blobs);
}

