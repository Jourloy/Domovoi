/**
 * The fragmented perspective wireframe of a form (00.md section 20.14): every feature edge is broken into dashes of irregular length with gaps
 * and several brightnesses; the pattern drifts slowly along the edge and every dash breathes slowly (no strobing). There is no hidden-line
 * removal. Lines are rasterised on the grid of CSS pixels into merged rectangles, so they are crisp and pixel-stepped, never soft. A port of
 * the approved prototype; the numbers are the ones its owner looked at. No DOM here but the canvas context that `paint` receives; no random
 * numbers but the seeded ones, so a form looks the same on every load.
 */
import {
	buildEdges,
	camera,
	dot,
	edgeKey,
	mergeCollinear,
	type AtmosphereWirePart,
	type WireEdge,
	type WireVec,
} from "./form";

/** The tunables of the drawing, in one place. */
export const WIRE_CONFIG = {
	/** Field of view across the canvas width, degrees. */
	fovH: 40,
	/** Camera lift above the horizon, degrees. */
	pitch: 24,
	/** Turn 0 is the isometric yaw of the static mark. */
	yaw0: 45,
	/** Screen radius of the turning disc, as a share of the canvas width. */
	discR: 0.5,
	/** The default cap of the form's height, as a share of the canvas height; a tall form needs less crop (prop `maxHeight`). */
	maxHeight: 1.25,
	/** Overall brightness before the levels clamp at 1. */
	gain: 2.0,
	/** Alpha buckets. */
	levels: 6,
	/** A dash fainter than this is not drawn. */
	minAlpha: 0.2,
	/** Share of an edge's length that is gap. */
	gapMin: 0.1,
	gapMax: 0.38,
	/** Dash length, world units. */
	dashMin: 0.2,
	dashMax: 1.5,
	/** Share of dashes drawn in the tint (the on-ink signature). */
	tintShare: 0.28,
	/** Share of dashes flagged 2 px thick (drawn thick only at the top two alpha levels). */
	thickShare: 0.8,
	/** Pattern drift, edge lengths per second (min, max). */
	drift: [0.012, 0.04],
	/** Slow brightness swell: frequency in Hz (min, max) and depth. */
	breathe: [0.05, 0.11],
	breatheAmp: 0.22,
	/** Brightness of the farthest edges relative to the nearest. */
	depthDim: 0.85,
	/** Share of edges that get a faint second copy, and its offset in px and strength. */
	ghost: 0.3,
	ghostDx: 3,
	ghostDy: -2,
	ghostA: 0.45,
} as const;

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Deterministic noise (mulberry32). */
function rng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
/** FNV-1a of a string. */
function strSeed(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/** One dash over t in [0, 1) of its edge: start, end, alpha, tint (0|1), thick (0|1), breathing phase, breathing frequency. */
type Dash = [number, number, number, number, number, number, number];
type PreparedEdge = {
	a: WireVec;
	b: WireVec;
	speed: number;
	phase: number;
	dashes: Dash[];
	ghost: Dash[] | null;
	ghostPhase: number;
};
/** A form ready to draw: its edges centred on the origin, the radius of the horizontal and of the full extent. */
export type PreparedWire = {edges: PreparedEdge[]; rh: number; r3: number};

/** The dash pattern of one edge of world length `len`. The order of the random draws is part of the look; do not reorder. */
function pattern(r: () => number, len: number): Dash[] {
	const C = WIRE_CONFIG;
	const gapShare = C.gapMin + (C.gapMax - C.gapMin) * r();
	const segs: Dash[] = [];
	let pos = r() * 0.1;
	// Mean dash ~0.45 world units, mean gap ~0.11 at gapShare 0.22: scale the gaps so the edge's gap share lands on gapShare.
	const gk = gapShare / 0.22;
	while (pos < 1 - 1e-4) {
		// Ticks and runs.
		const world =
			r() < 0.28 ? 0.035 + 0.1 * r() : C.dashMin + (C.dashMax - C.dashMin) * Math.pow(r(), 1.3);
		const end = Math.min(1, pos + world / len);
		const tint = r() < C.tintShare ? 1 : 0;
		const thick = r() < C.thickShare ? 1 : 0;
		const a = 1 - 0.74 * Math.pow(r(), 2.2);
		const fr = C.breathe[0] + (C.breathe[1] - C.breathe[0]) * r();
		const ph = r();
		if (r() < 0.4 && end - pos > 0.1) {
			// Brightness steps inside one dash.
			const m = pos + (end - pos) * (0.3 + 0.4 * r());
			segs.push([pos, m, a, tint, thick, ph, fr]);
			segs.push([m, end, a * (0.35 + 0.65 * r()), tint, 0, r(), fr]);
		} else segs.push([pos, end, a, tint, thick, ph, fr]);
		let gw = (0.025 + 0.3 * Math.pow(r(), 2)) * gk;
		// The odd long dropout.
		if (r() < 0.06) gw += 0.25 + 0.3 * r();
		pos = end + gw / len;
	}
	return segs;
}

/**
 * Turns the parts of a form into a drawing: the feature edges (those named in `dropEdges` left out), collinear runs merged, centred on the middle of
 * the box, each with its dash pattern. `seed` makes the pattern: the same word gives the same drawing.
 */
export function prepareWire(
	parts: readonly AtmosphereWirePart[],
	seed: string,
	dropEdges: readonly string[] = []
): PreparedWire {
	const C = WIRE_CONFIG;
	const dropped = new Set(dropEdges);
	const kept = buildEdges(parts).filter(e => !dropped.has(edgeKey(e.a, e.b)));
	const edges: WireEdge[] = mergeCollinear(kept);
	let x0 = Infinity;
	let x1 = -Infinity;
	let y0 = Infinity;
	let y1 = -Infinity;
	let z0 = Infinity;
	let z1 = -Infinity;
	for (const e of edges)
		for (const p of [e.a, e.b]) {
			x0 = Math.min(x0, p[0]);
			x1 = Math.max(x1, p[0]);
			y0 = Math.min(y0, p[1]);
			y1 = Math.max(y1, p[1]);
			z0 = Math.min(z0, p[2]);
			z1 = Math.max(z1, p[2]);
		}
	const c: WireVec = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
	let rh = 0;
	let r3 = 0;
	const seed0 = strSeed(seed);
	const list = edges.map((e, i): PreparedEdge => {
		const a: WireVec = [e.a[0] - c[0], e.a[1] - c[1], e.a[2] - c[2]];
		const b: WireVec = [e.b[0] - c[0], e.b[1] - c[1], e.b[2] - c[2]];
		for (const p of [a, b]) {
			rh = Math.max(rh, Math.hypot(p[0], p[1]));
			r3 = Math.max(r3, Math.hypot(p[0], p[1], p[2]));
		}
		const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
		const r = rng(seed0 + i * 7919);
		let speed = C.drift[0] + (C.drift[1] - C.drift[0]) * r();
		if (r() < 0.5) speed = -speed;
		const dashes = pattern(r, len);
		const phase = r();
		const ghost = r() < C.ghost;
		const ghostPhase = r();
		return {a, b, speed, phase, dashes, ghost: ghost ? [] : null, ghostPhase};
	});
	// The faint copies get their own pattern, from their own seed.
	list.forEach((e, i) => {
		if (!e.ghost) return;
		const a = e.a;
		const b = e.b;
		e.ghost = pattern(
			rng(seed0 + i * 104729 + 13),
			Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
		);
	});
	return {edges: list, rh, r3};
}

/** The camera of a canvas of W x H CSS pixels: focal length, distance, centre. */
export type WireLens = {W: number; H: number; F: number; D: number; cx: number; cy: number};

/** Fits the form to the canvas: the turning disc fills the width, then the form is pushed back until it is no taller than `maxHeight` of the height. */
export function lensFor(
	pr: PreparedWire,
	W: number,
	H: number,
	maxHeight: number = WIRE_CONFIG.maxHeight
): WireLens {
	const C = WIRE_CONFIG;
	const F = W / 2 / Math.tan((C.fovH * Math.PI) / 360);
	const rpx = C.discR * W;
	let D = (F * pr.rh) / rpx;
	D = Math.max(D, pr.r3 * 1.6);
	for (let it = 0; it < 3; it++) {
		let mn = Infinity;
		let mx = -Infinity;
		for (let a = 0; a < 360; a += 20) {
			const cam = camera(C.yaw0 + a, C.pitch);
			for (const e of pr.edges)
				for (const p of [e.a, e.b]) {
					const y = (F * dot(p, cam.u)) / (D - dot(p, cam.c));
					mn = Math.min(mn, y);
					mx = Math.max(mx, y);
				}
		}
		const h = mx - mn;
		const lim = maxHeight * H;
		if (h > lim) D *= 1 + (h / lim - 1) * 0.9 + 0.01;
		else break;
	}
	return {W, H, F, D, cx: W / 2, cy: H / 2};
}

/** The rectangles of one (tint, alpha level) bucket, flat: x, y, w, h in CSS pixels, repeated. */
export type WireBuckets = number[][];

export function makeBuckets(): WireBuckets {
	const b: number[][] = [];
	for (let i = 0; i < 2 * WIRE_CONFIG.levels; i++) b.push([]);
	return b;
}

/** Rasterises a line on the CSS-pixel grid into rectangles (runs of pixels merged), clipped to the canvas with a small margin. */
function rasterLine(
	out: number[],
	W: number,
	H: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	thick: boolean
) {
	const m = 2;
	const dx = x1 - x0;
	const dy = y1 - y0;
	let t0 = 0;
	let t1 = 1;
	const p = [-dx, dx, -dy, dy];
	const q = [x0 + m, W + m - x0, y0 + m, H + m - y0];
	for (let i = 0; i < 4; i++) {
		const pi = p[i]!;
		const qi = q[i]!;
		if (pi === 0) {
			if (qi < 0) return;
		} else {
			const t = qi / pi;
			if (pi < 0) {
				if (t > t1) return;
				if (t > t0) t0 = t;
			} else {
				if (t < t0) return;
				if (t < t1) t1 = t;
			}
		}
	}
	const ax = Math.round(x0 + t0 * dx);
	const ay = Math.round(y0 + t0 * dy);
	const bx = Math.round(x0 + t1 * dx);
	const by = Math.round(y0 + t1 * dy);
	const ddx = bx - ax;
	const ddy = by - ay;
	const adx = Math.abs(ddx);
	const ady = Math.abs(ddy);
	const th = thick ? 2 : 1;
	if (adx === 0 && ady === 0) {
		out.push(ax, ay, 1, th);
		return;
	}
	if (adx >= ady) {
		const sx = ddx > 0 ? 1 : -1;
		let runStart = ax;
		let cur = ay;
		for (let i = 1; i <= adx; i++) {
			const x = ax + sx * i;
			const y = Math.round(ay + (ddy * i) / adx);
			if (y !== cur) {
				out.push(Math.min(runStart, x - sx), cur, Math.abs(x - sx - runStart) + 1, th);
				runStart = x;
				cur = y;
			}
		}
		out.push(Math.min(runStart, bx), cur, Math.abs(bx - runStart) + 1, th);
	} else {
		const sy = ddy > 0 ? 1 : -1;
		let runStart = ay;
		let cur = ax;
		for (let i = 1; i <= ady; i++) {
			const y = ay + sy * i;
			const x = Math.round(ax + (ddx * i) / ady);
			if (x !== cur) {
				out.push(cur, Math.min(runStart, y - sy), th, Math.abs(y - sy - runStart) + 1);
				runStart = y;
				cur = x;
			}
		}
		out.push(cur, Math.min(runStart, by), th, Math.abs(by - runStart) + 1);
	}
}

/** One edge: the dashes of `dashes`, projected through the lens into the buckets. */
function edgeDashes(
	B: WireBuckets,
	L: WireLens,
	cam: ReturnType<typeof camera>,
	e: PreparedEdge,
	dashes: Dash[],
	phase: number,
	time: number,
	ampMul: number,
	ox: number,
	oy: number,
	near: number
) {
	const C = WIRE_CONFIG;
	const {a, b} = e;
	const xa = dot(a, cam.r);
	const ya = dot(a, cam.u);
	const za = L.D - dot(a, cam.c);
	const xb = dot(b, cam.r);
	const yb = dot(b, cam.u);
	const zb = L.D - dot(b, cam.c);
	const lv = C.levels;
	const F = L.F;
	const cx = L.cx + ox;
	const cy = L.cy + oy;
	let shift = phase + e.speed * time;
	shift -= Math.floor(shift);
	const depthF = 1 - (1 - C.depthDim) * (1 - near);
	const draw = (s: number, en: number, g: Dash) => {
		const al =
			g[2] *
			(1 - C.breatheAmp * (0.5 + 0.5 * Math.sin(TAU * (g[6] * time + g[5])))) *
			depthF *
			ampMul *
			C.gain;
		let k = Math.round(Math.min(al, 1) * lv);
		if (k < 1) {
			if (al < C.minAlpha) return;
			k = 1;
		}
		if (k > lv) k = lv;
		const x0 = xa + (xb - xa) * s;
		const y0 = ya + (yb - ya) * s;
		const z0 = za + (zb - za) * s;
		const x1 = xa + (xb - xa) * en;
		const y1 = ya + (yb - ya) * en;
		const z1 = za + (zb - za) * en;
		const bucket = B[g[3] * lv + k - 1];
		if (bucket)
			rasterLine(
				bucket,
				L.W,
				L.H,
				cx + (F * x0) / z0,
				cy - (F * y0) / z0,
				cx + (F * x1) / z1,
				cy - (F * y1) / z1,
				g[4] === 1 && k >= lv - 1
			);
	};
	for (const g of dashes) {
		let s = g[0] + shift;
		let en = g[1] + shift;
		if (s >= 1) {
			s -= 1;
			en -= 1;
		}
		if (en > 1) {
			draw(s, 1, g);
			draw(0, en - 1, g);
		} else draw(s, en, g);
	}
}

/**
 * Draws the whole form into the context. `deg`: the turn from the isometric view of the mark, degrees; `time`: seconds, drives the shimmer;
 * `dpr`: device pixels per CSS pixel (the canvas is W*dpr wide). `main` and `tint` are CSS colours.
 */
export function paintWire(
	ctx: CanvasRenderingContext2D,
	pr: PreparedWire,
	L: WireLens,
	B: WireBuckets,
	deg: number,
	time: number,
	dpr: number,
	main: string,
	tint: string
) {
	const C = WIRE_CONFIG;
	const cam = camera(C.yaw0 + deg, C.pitch);
	const lv = C.levels;
	const zNear = L.D - pr.r3;
	const zFar = L.D + pr.r3;
	for (const bucket of B) bucket.length = 0;
	for (const e of pr.edges) {
		const mid: WireVec = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2, (e.a[2] + e.b[2]) / 2];
		const zm = L.D - dot(mid, cam.c);
		const near = clamp((zFar - zm) / (zFar - zNear), 0, 1);
		edgeDashes(B, L, cam, e, e.dashes, e.phase, time, 1, 0, 0, near);
		if (e.ghost)
			edgeDashes(B, L, cam, e, e.ghost, e.ghostPhase, time, C.ghostA, C.ghostDx, C.ghostDy, near);
	}
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
	for (let ti = 0; ti < 2; ti++)
		for (let k = 1; k <= lv; k++) {
			const arr = B[ti * lv + k - 1];
			if (!arr || !arr.length) continue;
			ctx.globalAlpha = k / lv;
			ctx.fillStyle = ti ? tint : main;
			ctx.beginPath();
			for (let i = 0; i < arr.length; i += 4) {
				const ax = arr[i]!;
				const ay = arr[i + 1]!;
				const x = Math.round(ax * dpr);
				const y = Math.round(ay * dpr);
				const w = Math.round((ax + arr[i + 2]!) * dpr) - x;
				const h = Math.round((ay + arr[i + 3]!) * dpr) - y;
				ctx.rect(x, y, w || 1, h || 1);
			}
			ctx.fill();
		}
	ctx.globalAlpha = 1;
}
