// Shared line renderer for the «Формы» marks.
// Input: a part list (boxes and ramps on an integer module lattice) + a view (yaw, pitch).
// Output: visible edges as 2D polylines, hidden lines removed analytically, then an SVG string.
// No Node imports. The geometry part (buildModel, camera) has a TypeScript twin in src/components/AtmosphereWireHero/form.ts; keep them in step.
//
// Parts:
//   { box:[x0,y0,z0,x1,y1,z1] }              axis-aligned block, integer corners
//   { ramp:[x,y,z,'+x'|'-x'|'+y'|'-y'] }     one cell cut by a diagonal plane, high side on the named direction
//   { cut:[x0,y0,z0,x1,y1,z1] }              removes cells (applied after every box and ramp)
//   `ramps:[[...],[...]]` and `cuts:[[...]]` are list forms of the two last kinds; every part may carry a `name`.
// World axes: x, y horizontal, z up. Yaw turns the camera around z, pitch lifts it.

const EPS = 1e-6;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const vkey = (p) => p.map((v) => Math.round(v * 1000) / 1000).join(',');

// ---------- solid -> exposed faces and feature edges ----------
function cellFaces(i, j, k, cell) {
  // returns polygons (arrays of 3D points) in world coordinates, normals fixed later
  const P = (x, y, z) => [i + x, j + y, k + z];
  const sq = {
    x0: [P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)],
    x1: [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)],
    y0: [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)],
    y1: [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)],
    z0: [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)],
    z1: [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)],
  };
  if (!cell.dir) return Object.values(sq);
  // canonical ramp rises toward +x; rotate the local (x,y) by quarter turns for the other directions
  const turns = { '+x': 0, '+y': 1, '-x': 2, '-y': 3 }[cell.dir];
  const R = (x, y, z) => { let u = x, v = y; for (let t = 0; t < turns; t++) { const nu = 1 - v, nv = u; u = nu; v = nv; } return P(u, v, z); };
  return [
    [R(0, 0, 0), R(1, 0, 0), R(1, 1, 0), R(0, 1, 0)],            // bottom
    [R(1, 0, 0), R(1, 1, 0), R(1, 1, 1), R(1, 0, 1)],            // high wall
    [R(0, 0, 0), R(1, 0, 1), R(1, 1, 1), R(0, 1, 0)],            // slope
    [R(0, 0, 0), R(1, 0, 0), R(1, 0, 1)],                        // side triangle y=0
    [R(0, 1, 0), R(1, 1, 0), R(1, 1, 1)],                        // side triangle y=1
  ];
}

export function buildModel(parts) {
  const cells = new Map();
  const ck = (i, j, k) => `${i},${j},${k}`;
  for (const p of parts) {
    for (const [x0, y0, z0, x1, y1, z1] of p.boxes || (p.box ? [p.box] : [])) {
      for (let i = x0; i < x1; i++) for (let j = y0; j < y1; j++) for (let k = z0; k < z1; k++) cells.set(ck(i, j, k), { i, j, k });
    }
    const ramps = p.ramps || (p.ramp ? [p.ramp] : []);
    for (const [i, j, k, dir] of ramps) cells.set(ck(i, j, k), { i, j, k, dir });
  }
  for (const p of parts) {
    const cuts = p.cuts || (p.cut ? [p.cut] : []);
    for (const [x0, y0, z0, x1, y1, z1] of cuts) {
      for (let i = x0; i < x1; i++) for (let j = y0; j < y1; j++) for (let k = z0; k < z1; k++) cells.delete(ck(i, j, k));
    }
  }
  // gather faces; a polygon produced by two cells (same vertex set) is internal and cancels
  const byKey = new Map();
  for (const c of cells.values()) {
    const ctr = [c.i + 0.5, c.j + 0.5, c.k + 0.5];
    for (const poly of cellFaces(c.i, c.j, c.k, c)) {
      const key = poly.map(vkey).sort().join('|');
      const cen = poly.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / poly.length);
      let n = norm(cross(sub(poly[1], poly[0]), sub(poly[2], poly[0])));
      if (dot(n, sub(cen, ctr)) < 0) n = n.map((v) => -v);
      const e = byKey.get(key);
      if (e) e.count++; else byKey.set(key, { poly, n, count: 1, key });
    }
  }
  const faces = [...byKey.values()].filter((f) => f.count === 1).map((f) => ({ poly: f.poly, n: f.n, d: dot(f.n, f.poly[0]) }));
  // edges: boundary of exposed faces; two coplanar faces on an edge = seam, not drawn
  const edges = new Map();
  for (const f of faces) {
    for (let a = 0; a < f.poly.length; a++) {
      const p = f.poly[a], q = f.poly[(a + 1) % f.poly.length];
      const kp = vkey(p), kq = vkey(q), key = kp < kq ? `${kp}~${kq}` : `${kq}~${kp}`;
      let e = edges.get(key);
      if (!e) edges.set(key, (e = { a: kp < kq ? p : q, b: kp < kq ? q : p, faces: [] }));
      e.faces.push(f);
    }
  }
  const feature = [];
  for (const e of edges.values()) {
    if (e.faces.length === 2) {
      const [f, g] = e.faces;
      if (Math.abs(dot(f.n, g.n) - 1) < 1e-6 && Math.abs(f.d - g.d) < 1e-6) continue;
    }
    feature.push({ a: e.a, b: e.b });
  }
  return { faces, edges: feature, cells: cells.size };
}

// ---------- camera ----------
export function camera(yawDeg, pitchDeg) {
  const th = (yawDeg * Math.PI) / 180, ph = (pitchDeg * Math.PI) / 180;
  const c = [Math.sin(th) * Math.cos(ph), -Math.cos(th) * Math.cos(ph), Math.sin(ph)];     // toward the viewer
  const r = [Math.cos(th), Math.sin(th), 0];                                                // screen right
  const u = [-Math.sin(ph) * Math.sin(th), Math.sin(ph) * Math.cos(th), Math.cos(ph)];     // screen up
  return { c, r, u };
}
const scr = (cam, p) => [dot(p, cam.r), -dot(p, cam.u)];

// ---------- hidden-line removal ----------
// Clip the segment A..B (screen A2..B2) against a convex polygon (inclusive); returns [t0,t1] or null
function clipConvex(A2, B2, poly2) {
  let area = 0;
  for (let i = 0; i < poly2.length; i++) { const p = poly2[i], q = poly2[(i + 1) % poly2.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const sgn = area > 0 ? 1 : -1;
  let t0 = 0, t1 = 1;
  const dx = B2[0] - A2[0], dy = B2[1] - A2[1];
  for (let i = 0; i < poly2.length; i++) {
    const p = poly2[i], q = poly2[(i + 1) % poly2.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    // inside when sgn * cross(e, X - p) >= -eps
    const f0 = sgn * (ex * (A2[1] - p[1]) - ey * (A2[0] - p[0]));
    const fd = sgn * (ex * dy - ey * dx);
    const tol = 1e-7 * Math.hypot(ex, ey);
    if (Math.abs(fd) < 1e-12) { if (f0 < -tol) return null; continue; }
    const t = (-tol - f0) / fd;
    if (fd > 0) { if (t > t0) t0 = t; } else { if (t < t1) t1 = t; }
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

export function visibleSegments(model, cam) {
  const front = model.faces.filter((f) => dot(f.n, cam.c) > 1e-9).map((f) => ({ f, p2: f.poly.map((p) => scr(cam, p)) }));
  const out = [];
  for (const e of model.edges) {
    const A2 = scr(cam, e.a), B2 = scr(cam, e.b);
    if (Math.hypot(B2[0] - A2[0], B2[1] - A2[1]) < 1e-9) continue;
    const hidden = [];
    const dAB = sub(e.b, e.a);
    for (const { f, p2 } of front) {
      const iv = clipConvex(A2, B2, p2);
      if (!iv) continue;
      // depth of the face above the edge point along the view ray: s(t) = (d - n.X(t)) / (n.c)
      const nc = dot(f.n, cam.c);
      const s = (t) => (f.d - dot(f.n, [e.a[0] + t * dAB[0], e.a[1] + t * dAB[1], e.a[2] + t * dAB[2]])) / nc;
      const s0 = s(iv[0]), s1 = s(iv[1]);
      if (s0 <= EPS && s1 <= EPS) continue;
      if (s0 > EPS && s1 > EPS) { hidden.push(iv); continue; }
      // the face plane crosses the edge inside the clip interval: keep only the nearer part
      const tc = iv[0] + ((iv[1] - iv[0]) * (0 - s0)) / (s1 - s0);
      hidden.push(s0 > EPS ? [iv[0], tc] : [tc, iv[1]]);
    }
    hidden.sort((x, y) => x[0] - y[0]);
    let cur = 0;
    const vis = [];
    for (const [h0, h1] of hidden) { if (h0 > cur + 1e-7) vis.push([cur, h0]); cur = Math.max(cur, h1); }
    if (cur < 1 - 1e-7) vis.push([cur, 1]);
    for (const [v0, v1] of vis) {
      if ((v1 - v0) * Math.hypot(B2[0] - A2[0], B2[1] - A2[1]) < 1e-4) continue;
      out.push([[A2[0] + v0 * (B2[0] - A2[0]), A2[1] + v0 * (B2[1] - A2[1])], [A2[0] + v1 * (B2[0] - A2[0]), A2[1] + v1 * (B2[1] - A2[1])]]);
    }
  }
  return out;
}

// ---------- segments -> polylines ----------
const q4 = (v) => Math.round(v * 1e4) / 1e4;
export function polylines(segs) {
  // 1) union collinear overlapping segments
  const lines = new Map();
  for (const [p, q] of segs) {
    let dx = q[0] - p[0], dy = q[1] - p[1]; const L = Math.hypot(dx, dy); dx /= L; dy /= L;
    if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) { dx = -dx; dy = -dy; }
    const off = q4(-dy * p[0] + dx * p[1]);
    const key = `${q4(dx)}|${q4(dy)}|${off}`;
    let g = lines.get(key);
    if (!g) lines.set(key, (g = { dx, dy, o: [p[0], p[1]], iv: [] }));
    const t = (x) => (x[0] - g.o[0]) * dx + (x[1] - g.o[1]) * dy;
    const a = t(p), b = t(q);
    g.iv.push(a < b ? [a, b] : [b, a]);
  }
  const uni = [];
  for (const g of lines.values()) {
    g.iv.sort((x, y) => x[0] - y[0]);
    let cur = null;
    const flush = () => { if (cur) uni.push([[g.o[0] + cur[0] * g.dx, g.o[1] + cur[0] * g.dy], [g.o[0] + cur[1] * g.dx, g.o[1] + cur[1] * g.dy]]); };
    for (const iv of g.iv) { if (cur && iv[0] <= cur[1] + 1e-6) cur[1] = Math.max(cur[1], iv[1]); else { flush(); cur = [iv[0], iv[1]]; } }
    flush();
  }
  // 2) chain at vertices of degree 2
  const vk = (p) => `${q4(p[0])},${q4(p[1])}`;
  const adj = new Map(), pos = new Map();
  uni.forEach(([p, q], i) => { for (const v of [p, q]) { const k = vk(v); pos.set(k, v); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
  const used = new Set(), res = [];
  const other = (i, k) => { const [p, q] = uni[i]; return vk(p) === k ? vk(q) : vk(p); };
  const walk = (startK, i0) => {
    const pts = [pos.get(startK)]; let k = startK, i = i0;
    for (;;) {
      used.add(i); k = other(i, k); pts.push(pos.get(k));
      const nxt = adj.get(k).filter((j) => !used.has(j));
      if (adj.get(k).length !== 2 || !nxt.length) break;
      i = nxt[0];
    }
    return pts;
  };
  for (const [k, list] of adj) if (list.length !== 2) for (const i of list) if (!used.has(i)) res.push({ pts: walk(k, i), closed: false });
  for (const [k, list] of adj) for (const i of list) if (!used.has(i)) { const pts = walk(k, i); pts.pop(); res.push({ pts, closed: true }); }
  // 3) drop collinear interior vertices
  for (const r of res) {
    const P = r.pts, keep = [];
    for (let a = 0; a < P.length; a++) {
      const prev = P[(a - 1 + P.length) % P.length], next = P[(a + 1) % P.length], cur = P[a];
      if (!r.closed && (a === 0 || a === P.length - 1)) { keep.push(cur); continue; }
      const cr = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
      const dp = (cur[0] - prev[0]) * (next[0] - cur[0]) + (cur[1] - prev[1]) * (next[1] - cur[1]);
      if (Math.abs(cr) > 1e-6 || dp < 0) keep.push(cur);
    }
    r.pts = keep;
  }
  return res;
}

// ---------- fit + SVG ----------
export const STATIC_VIEW = { yaw: 45, pitch: Math.atan(1 / Math.SQRT2) * 180 / Math.PI };   // true isometric, 35.264°

export function lines(parts, view = STATIC_VIEW, filter = null) {
  const model = buildModel(parts), cam = camera(view.yaw, view.pitch);
  let segs = visibleSegments(model, cam);
  if (filter) segs = applyFilter(model, cam, segs, filter);
  return polylines(segs);
}

// Simplified variants. filter = { drop: [3D segments to remove], silhouette: true, keep: [3D segments] }
// silhouette: drop every visible segment that has drawn faces on both sides on screen, except those lying on a 'keep' 3D segment.
function pointInConvex(pt, poly2) {
  let area = 0;
  for (let i = 0; i < poly2.length; i++) { const p = poly2[i], q = poly2[(i + 1) % poly2.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const sgn = area > 0 ? 1 : -1;
  for (let i = 0; i < poly2.length; i++) {
    const p = poly2[i], q = poly2[(i + 1) % poly2.length];
    if (sgn * ((q[0] - p[0]) * (pt[1] - p[1]) - (q[1] - p[1]) * (pt[0] - p[0])) <= 1e-9) return false;
  }
  return true;
}
function applyFilter(model, cam, segs, filter) {
  const front = model.faces.filter((f) => dot(f.n, cam.c) > 1e-9).map((f) => f.poly.map((p) => scr(cam, p)));
  const keep = (filter.keep || []).map(([a, b]) => [scr(cam, a), scr(cam, b)]);
  const onKeep = (p) => keep.some(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
    if (t < -1e-6 || t > 1 + 1e-6) return false;
    return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]) < 1e-4;
  });
  const drop = (filter.drop || []).map(([a, b]) => [scr(cam, a), scr(cam, b)]);
  const onSeg = (list, p) => list.some(([a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
    if (t < -1e-6 || t > 1 + 1e-6) return false;
    return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]) < 1e-4;
  });
  return segs.filter(([p, q]) => {
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (onSeg(drop, mid)) return false;
    if (onKeep(mid)) return true;
    if (!filter.silhouette) return true;
    const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), nx = -dy / L * 0.03, ny = dx / L * 0.03;
    const a = [mid[0] + nx, mid[1] + ny], b = [mid[0] - nx, mid[1] - ny];
    const ca = front.some((f) => pointInConvex(a, f)), cb = front.some((f) => pointInConvex(b, f));
    return !(ca && cb);
  });
}

export function bounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { pts } of polys) for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// stroke rule: stroke = size / ratio, never thinner than minPx. The longer side of the outer figure (centre line + stroke) fills `size`.
export function strokeFor(size, ratio, minPx = 0) { return Math.max(size / ratio, minPx); }

export function fitTransform(polys, size, stroke, opts = {}) {
  const b = bounds(polys);
  const fit = (size - stroke) / Math.max(b.w, b.h);
  const k = opts.k ? Math.min(opts.k, fit) : fit;
  const cx = opts.cx ?? (b.x0 + b.x1) / 2, cy = opts.cy ?? (b.y0 + b.y1) / 2;
  return { k, tx: size / 2 - cx * k, ty: size / 2 - cy * k, stroke, bounds: b };
}

export const fmt = (v) => String(Math.round(v * 100) / 100);
export function pathData(polys, T) {
  return polys.map(({ pts, closed }) => 'M' + pts.map(([x, y]) => `${fmt(x * T.k + T.tx)} ${fmt(y * T.k + T.ty)}`).join('L') + (closed ? 'Z' : '')).join('');
}

// One complete SVG string. size: viewBox side; ratio: stroke divisor; color; minPx: smallest stroke.
// everything a caller needs to draw the mark: polylines, transform, stroke, path data
export function layout(parts, { view = STATIC_VIEW, size = 160, ratio = 14, minPx = 0, unit160 = 0, filter = null } = {}) {
  const polys = lines(parts, view, filter), stroke = strokeFor(size, ratio, minPx), T = fitTransform(polys, size, stroke, unit160 ? { k: (unit160 * size) / 160 } : {});
  return { polys, T, stroke, d: pathData(polys, T), cam: camera(view.yaw, view.pitch) };
}
// world point -> pixel position inside the mark's viewBox
export function toPixel(L, p) { const [sx, sy] = scr(L.cam, p); return [sx * L.T.k + L.T.tx, sy * L.T.k + L.T.ty]; }

export function svg(parts, { view = STATIC_VIEW, size = 160, ratio = 14, minPx = 0, color = '#181918', title = '', comment = '', ns = true, extraAttrs = '', unit160 = 0, filter = null } = {}) {
  const { stroke, d } = layout(parts, { view, size, ratio, minPx, unit160, filter });
  return `<svg${ns ? ' xmlns="http://www.w3.org/2000/svg"' : ''} width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"${extraAttrs} fill="none" role="img"${title ? ` aria-label="${title}"` : ' aria-hidden="true"'}>${comment ? `<!-- ${comment} -->` : ''}<path d="${d}" fill="none" stroke="${color}" stroke-width="${fmt(stroke)}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
