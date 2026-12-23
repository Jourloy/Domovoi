/**
 * The form of a product as a solid on an integer lattice, and the feature edges of that solid (00.md section 20.14). A TypeScript port of the
 * geometry half of `scripts/line-marks/render.mjs` (`buildModel`, `camera`), which draws the static mark from the same parts: change one, change
 * the other. No DOM, no random numbers; the same parts give the same edges.
 *
 * Parts (the format of `geometry.json` of a product, `products.<name>.parts`):
 *   `box` / `boxes`    axis-aligned blocks `[x0, y0, z0, x1, y1, z1]` with integer corners
 *   `ramp` / `ramps`   one cell cut by a diagonal plane, `[x, y, z, dir]`, the high side on `dir` (`+x`, `-x`, `+y`, `-y`)
 *   `cut` / `cuts`     blocks removed from the solid, applied after every box and ramp
 * World axes: x and y horizontal, z up.
 */

export type WireVec = [number, number, number];

/** One part of the form. The loose number types keep a parsed JSON file assignable; the shapes are in the comment of the file. */
export type AtmosphereWirePart = {
	name?: string;
	box?: readonly number[];
	boxes?: readonly (readonly number[])[];
	ramp?: readonly (number | string)[];
	ramps?: readonly (readonly (number | string)[])[];
	cut?: readonly number[];
	cuts?: readonly (readonly number[])[];
};

/** A feature edge of the solid. */
export type WireEdge = {a: WireVec; b: WireVec};

/** The camera basis: `c` toward the viewer, `r` screen right, `u` screen up. */
export type WireCamera = {c: WireVec; r: WireVec; u: WireVec};

export const dot = (a: WireVec, b: WireVec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: WireVec, b: WireVec): WireVec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: WireVec, b: WireVec): WireVec => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
const norm = (a: WireVec): WireVec => {
	const l = Math.hypot(a[0], a[1], a[2]);
	return [a[0] / l, a[1] / l, a[2] / l];
};
const vkey = (p: WireVec): string => p.map(v => Math.round(v * 1000) / 1000).join(",");

type Cell = {i: number; j: number; k: number; dir?: string};
type Face = {poly: WireVec[]; n: WireVec; d: number};

/** The polygons of one cell in world coordinates; a ramp turns by quarter turns around its own centre column. */
function cellFaces({i, j, k, dir}: Cell): WireVec[][] {
	const P = (x: number, y: number, z: number): WireVec => [i + x, j + y, k + z];
	if (!dir) {
		return [
			[P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)],
			[P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)],
			[P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)],
			[P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)],
			[P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)],
			[P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)],
		];
	}
	// The canonical ramp rises toward +x; the other directions turn the local (x, y) by quarter turns.
	const turns = {"+x": 0, "+y": 1, "-x": 2, "-y": 3}[dir as "+x"] ?? 0;
	const R = (x: number, y: number, z: number): WireVec => {
		let u = x;
		let v = y;
		for (let t = 0; t < turns; t++) {
			const nu = 1 - v;
			const nv = u;
			u = nu;
			v = nv;
		}
		return P(u, v, z);
	};
	return [
		[R(0, 0, 0), R(1, 0, 0), R(1, 1, 0), R(0, 1, 0)],
		[R(1, 0, 0), R(1, 1, 0), R(1, 1, 1), R(1, 0, 1)],
		[R(0, 0, 0), R(1, 0, 1), R(1, 1, 1), R(0, 1, 0)],
		[R(0, 0, 0), R(1, 0, 0), R(1, 0, 1)],
		[R(0, 1, 0), R(1, 1, 0), R(1, 1, 1)],
	];
}

/** The six numbers of a box, or null for anything else. */
function asBox(v: readonly number[]): [number, number, number, number, number, number] | null {
	return v.length >= 6 ? [v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!] : null;
}

/** The feature edges of the solid: the boundary of the exposed faces, a seam between two coplanar faces is not an edge. */
export function buildEdges(parts: readonly AtmosphereWirePart[]): WireEdge[] {
	const cells = new Map<string, Cell>();
	const ck = (i: number, j: number, k: number) => `${i},${j},${k}`;
	const fill = (box: readonly number[], put: (i: number, j: number, k: number) => void) => {
		const b = asBox(box);
		if (!b) return;
		for (let i = b[0]; i < b[3]; i++)
			for (let j = b[1]; j < b[4]; j++) for (let k = b[2]; k < b[5]; k++) put(i, j, k);
	};
	for (const p of parts) {
		for (const box of p.boxes ?? (p.box ? [p.box] : []))
			fill(box, (i, j, k) => cells.set(ck(i, j, k), {i, j, k}));
		for (const ramp of p.ramps ?? (p.ramp ? [p.ramp] : [])) {
			const [i, j, k, dir] = ramp;
			if (
				typeof i === "number" &&
				typeof j === "number" &&
				typeof k === "number" &&
				typeof dir === "string"
			)
				cells.set(ck(i, j, k), {i, j, k, dir});
		}
	}
	for (const p of parts)
		for (const cut of p.cuts ?? (p.cut ? [p.cut] : []))
			fill(cut, (i, j, k) => cells.delete(ck(i, j, k)));

	// A polygon made by two cells (the same vertex set) is internal and cancels.
	const byKey = new Map<string, {poly: WireVec[]; n: WireVec; count: number}>();
	for (const cell of cells.values()) {
		const centre: WireVec = [cell.i + 0.5, cell.j + 0.5, cell.k + 0.5];
		for (const poly of cellFaces(cell)) {
			const key = poly.map(vkey).sort().join("|");
			const sum = poly.reduce<WireVec>(
				(s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]],
				[0, 0, 0]
			);
			const middle: WireVec = [sum[0] / poly.length, sum[1] / poly.length, sum[2] / poly.length];
			let n = norm(cross(sub(poly[1]!, poly[0]!), sub(poly[2]!, poly[0]!)));
			if (dot(n, sub(middle, centre)) < 0) n = [-n[0], -n[1], -n[2]];
			const found = byKey.get(key);
			if (found) found.count++;
			else byKey.set(key, {poly, n, count: 1});
		}
	}
	const faces: Face[] = [...byKey.values()]
		.filter(f => f.count === 1)
		.map(f => ({poly: f.poly, n: f.n, d: dot(f.n, f.poly[0]!)}));

	const edges = new Map<string, {a: WireVec; b: WireVec; faces: Face[]}>();
	for (const f of faces) {
		for (let a = 0; a < f.poly.length; a++) {
			const p = f.poly[a]!;
			const q = f.poly[(a + 1) % f.poly.length]!;
			const kp = vkey(p);
			const kq = vkey(q);
			const key = kp < kq ? `${kp}~${kq}` : `${kq}~${kp}`;
			let e = edges.get(key);
			if (!e) {
				e = {a: kp < kq ? p : q, b: kp < kq ? q : p, faces: []};
				edges.set(key, e);
			}
			e.faces.push(f);
		}
	}
	const feature: WireEdge[] = [];
	for (const e of edges.values()) {
		if (e.faces.length === 2) {
			const [f, g] = e.faces as [Face, Face];
			if (Math.abs(dot(f.n, g.n) - 1) < 1e-6 && Math.abs(f.d - g.d) < 1e-6) continue;
		}
		feature.push({a: e.a, b: e.b});
	}
	return feature;
}

/** The camera for a turn (yaw) around z and a lift (pitch) above the horizon, degrees. */
export function camera(yawDeg: number, pitchDeg: number): WireCamera {
	const th = (yawDeg * Math.PI) / 180;
	const ph = (pitchDeg * Math.PI) / 180;
	return {
		c: [Math.sin(th) * Math.cos(ph), -Math.cos(th) * Math.cos(ph), Math.sin(ph)],
		r: [Math.cos(th), Math.sin(th), 0],
		u: [-Math.sin(ph) * Math.sin(th), Math.sin(ph) * Math.cos(th), Math.cos(ph)],
	};
}

/** The key of an edge, as `dropEdges` names it: the two ends as `x,y,z`, the smaller string first, joined by `|`. */
export function edgeKey(a: readonly number[], b: readonly number[]): string {
	const ka = a.join(",");
	const kb = b.join(",");
	return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/** Unions collinear edges that touch end to end, so a straight run is one line. */
export function mergeCollinear(edges: readonly WireEdge[]): WireEdge[] {
	type Group = {d: WireVec; o: WireVec; iv: [number, number][]};
	const groups = new Map<string, Group>();
	for (const e of edges) {
		let d: WireVec = [e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]];
		const len = Math.hypot(d[0], d[1], d[2]);
		d = [d[0] / len, d[1] / len, d[2] / len];
		const flip =
			d[0] < -1e-9 ||
			(Math.abs(d[0]) < 1e-9 && (d[1] < -1e-9 || (Math.abs(d[1]) < 1e-9 && d[2] < 0)));
		if (flip) d = [-d[0], -d[1], -d[2]];
		const t = dot(e.a, d);
		const o: WireVec = [e.a[0] - t * d[0], e.a[1] - t * d[1], e.a[2] - t * d[2]];
		const key = [...d, ...o].map(v => Math.round(v * 1e4) / 1e4).join(",");
		let g = groups.get(key);
		if (!g) {
			g = {d, o, iv: []};
			groups.set(key, g);
		}
		const ta = dot(e.a, d);
		const tb = dot(e.b, d);
		g.iv.push(ta < tb ? [ta, tb] : [tb, ta]);
	}
	const out: WireEdge[] = [];
	for (const g of groups.values()) {
		g.iv.sort((x, y) => x[0] - y[0]);
		let cur: [number, number] | null = null;
		const at = (t: number): WireVec => [
			g.o[0] + t * g.d[0],
			g.o[1] + t * g.d[1],
			g.o[2] + t * g.d[2],
		];
		for (const iv of g.iv) {
			if (cur && iv[0] <= cur[1] + 1e-6) cur[1] = Math.max(cur[1], iv[1]);
			else {
				if (cur) out.push({a: at(cur[0]), b: at(cur[1])});
				cur = [iv[0], iv[1]];
			}
		}
		if (cur) out.push({a: at(cur[0]), b: at(cur[1])});
	}
	return out;
}
