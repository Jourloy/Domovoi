/**
 * The DOM side of the quiet zones of `AtmosphereGlyphField` (00.md section 20.7): finding the elements that ask for one, measuring the extents
 * of their text against the field, the shape of the haze that stands behind them and the map of the zones. The arithmetic (the share at a point)
 * is `glyphQuietShare` and `glyphQuietHaze` in `src/glyph-field.ts`. No "use client": the functions run only in an effect of the client component.
 */
import {
	GLYPH_HAZE_BLUR,
	GLYPH_HAZE_BLUR_MAX,
	GLYPH_HAZE_BLUR_MIN,
	GLYPH_HAZE_SHAPE_TEXEL,
	GLYPH_QUIET_FEATHER,
	GLYPH_QUIET_PAD,
	glyphQuietHaze,
	glyphQuietShare,
	type GlyphQuietRect,
} from "../../glyph-field";

/** The attribute that marks a quiet zone: empty for the default level, `clear` for a zone with no characters at all (a card, a form). */
export const QUIET_ATTRIBUTE = "data-a00-glyph-quiet";
/** Set on every element the field has made a zone of (not by the product): the copy that stands on the field. */
export const COVERED_ATTRIBUTE = "data-a00-glyph-covered";
const FIELD = '[data-slot="glyph-field"]';
/** How many ancestors the search for the stage climbs at most. */
const MAX_DEPTH = 10;

/**
 * The stage of a field: the part of the page whose elements may ask it for a quiet zone. An ancestor marked `data-a00-glyph-stage` is
 * the stage; otherwise it is the outermost ancestor (below `main` and the body, at most ten levels up) that holds no other glyph field,
 * so two fields on one page never share the copy of one panel, and a hero finds its title, its text and its buttons, which are not
 * inside the texture slot the field sits in.
 */
export function findStage(root: HTMLElement): HTMLElement {
	const marked = root.closest<HTMLElement>("[data-a00-glyph-stage]");
	if (marked) return marked;
	let stage = root.parentElement ?? root;
	let node = root.parentElement;
	for (let depth = 0; node && depth < MAX_DEPTH; depth++, node = node.parentElement) {
		if (node === document.body || node === document.documentElement || node.matches('main, [role="main"]')) break;
		if (node.querySelectorAll(FIELD).length > 1) break;
		stage = node;
	}
	return stage;
}

/** The elements of the stage that ask for a quiet zone: the marked ones and, when the field has a `quiet` selector, those it matches. Never the field itself. */
export function findQuietElements(stage: HTMLElement, root: HTMLElement, selector?: string): HTMLElement[] {
	const marked = `[${QUIET_ATTRIBUTE}]`;
	let found: HTMLElement[];
	try {
		found = Array.from(stage.querySelectorAll<HTMLElement>(selector ? `${marked}, ${selector}` : marked));
	} catch {
		// A selector that does not parse leaves the marked elements.
		found = Array.from(stage.querySelectorAll<HTMLElement>(marked));
	}
	return found.filter(element => !root.contains(element) && !element.closest(FIELD));
}

/** Elements whose box is their own (a control, a picture): the zone takes the box and does not look inside. */
const ATOMIC = new Set(["img", "svg", "video", "canvas", "picture", "iframe", "object", "embed", "button", "input", "select", "textarea", "meter", "progress"]);
/** At most this many nodes of one element are looked at; past it the element's box is the zone. */
const NODE_BUDGET = 400;
/** Rects on one line whose gap is under this many px are one rect (a word in italics in the middle of a line). */
const LINE_GAP = 24;

/** The alpha of a computed colour (`rgba()`, `color(srgb ... / a)`, `transparent`); opaque where the browser prints no alpha. */
function colourAlpha(value: string): number {
	if (!value || value === "transparent") return 0;
	const legacy = /^rgba\(([^)]+)\)$/.exec(value);
	if (legacy) return Number(legacy[1]!.split(/[\s,/]+/).filter(Boolean)[3] ?? 1);
	const modern = /\/\s*([\d.]+)\s*\)$/.exec(value);
	return modern ? Number(modern[1]) : 1;
}

/** Whether an element paints a box of its own (a background or a border): the plate of a button, a badge, a card. */
function paintsBox(style: CSSStyleDeclaration): boolean {
	if (style.backgroundImage !== "none" || colourAlpha(style.backgroundColor) > 0.02) return true;
	return (
		(parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none") ||
		(parseFloat(style.borderBottomWidth) > 0 && style.borderBottomStyle !== "none") ||
		(parseFloat(style.borderLeftWidth) > 0 && style.borderLeftStyle !== "none") ||
		(parseFloat(style.borderRightWidth) > 0 && style.borderRightStyle !== "none")
	);
}

/** The line fragments of an element (one rect per line for an inline one), or its box. */
function boxes(element: Element, style: CSSStyleDeclaration): DOMRect[] {
	return style.display === "inline" ? Array.from(element.getClientRects()) : [element.getBoundingClientRect()];
}

/**
 * The extents of the text under `node`: one rect per line of every text node (`Range.getClientRects`, which is the glyphs of the line and not the width
 * of the block that holds them), the box of a control or a picture, and the box of an element that paints one of its own. Anything not displayed is skipped.
 * Returns false when the node budget ran out (the caller takes the box of the element instead).
 */
function collectText(node: Node, out: DOMRect[], range: Range, budget: {n: number}): boolean {
	for (let child = node.firstChild; child; child = child.nextSibling) {
		if (budget.n-- <= 0) return false;
		if (child.nodeType === 3) {
			if (!child.nodeValue || !child.nodeValue.trim()) continue;
			range.selectNodeContents(child);
			for (const rect of Array.from(range.getClientRects())) out.push(rect);
		} else if (child.nodeType === 1) {
			const element = child as Element;
			const style = getComputedStyle(element);
			if (style.display === "none" || style.visibility === "hidden") continue;
			// A typed word is boxed by its widest phrase: the zone takes that box, so a longer phrase is never typed over sharp characters.
			if (ATOMIC.has(element.localName) || paintsBox(style) || element.getAttribute("data-slot") === "typewriter") {
				out.push(...boxes(element, style));
				continue;
			}
			if (!collectText(element, out, range, budget)) return false;
		}
	}
	return true;
}

/** Rects that sit on one line and nearly touch become one: the zone follows the line, not the pieces of its markup. */
function mergeLines(rects: DOMRect[]): {left: number; top: number; right: number; bottom: number}[] {
	const merged: {left: number; top: number; right: number; bottom: number}[] = [];
	const sorted = rects.filter(rect => rect.width >= 1 && rect.height >= 1).sort((a, b) => a.top - b.top || a.left - b.left);
	for (const rect of sorted) {
		const into = merged.find(line => {
			const overlap = Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top);
			const gap = Math.max(line.left - rect.right, rect.left - line.right);
			return overlap > 0.5 * Math.min(line.bottom - line.top, rect.height) && gap <= LINE_GAP;
		});
		if (into) {
			into.left = Math.min(into.left, rect.left);
			into.top = Math.min(into.top, rect.top);
			into.right = Math.max(into.right, rect.right);
			into.bottom = Math.max(into.bottom, rect.bottom);
		} else merged.push({left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom});
	}
	return merged;
}

/** The zones of a field: its rects and the elements they came from (the count of zones is the count of elements that reached the field). */
export type MeasuredQuiet = {zones: GlyphQuietRect[]; elements: HTMLElement[]};

/**
 * The zones that reach the field, in px from its top-left corner (layout px: a scaled ancestor, like the stacked panel of a scene, is undone by the
 * ratio of the field's box to its layout size). A zone is the extent of the text of its element, line by line (not the border box of the block, which
 * is as wide as its column: a title of 600 px in a box of 820 px would silence 220 px of empty strip and leave a steep edge beside the letters), except
 * for the elements that paint a box of their own (a button, a card, a control; `clear` zones always): those take the box. Elements that are
 * not displayed, or hold no text and have no size, give none, and a zone farther from the field than its reach does not count.
 */
export function measureQuiet(candidates: readonly HTMLElement[], root: HTMLElement): MeasuredQuiet {
	const box = root.getBoundingClientRect();
	const layoutWidth = root.offsetWidth;
	const scale = layoutWidth > 0 && box.width > 0 ? box.width / layoutWidth : 1;
	const width = box.width / scale;
	const height = box.height / scale;
	const reach = GLYPH_QUIET_PAD + GLYPH_QUIET_FEATHER;
	const zones: GlyphQuietRect[] = [];
	const elements: HTMLElement[] = [];
	const range = document.createRange();
	for (const element of candidates) {
		const clear = element.getAttribute(QUIET_ATTRIBUTE) === "clear";
		const style = getComputedStyle(element);
		if (style.display === "none") continue;
		let rects: {left: number; top: number; right: number; bottom: number}[];
		const whole = boxes(element, style);
		if (clear || ATOMIC.has(element.localName) || paintsBox(style)) rects = whole.map(r => ({left: r.left, top: r.top, right: r.right, bottom: r.bottom}));
		else {
			const text: DOMRect[] = [];
			const complete = collectText(element, text, range, {n: NODE_BUDGET});
			const lines = complete ? mergeLines(text) : [];
			rects = lines.length ? lines : whole.map(r => ({left: r.left, top: r.top, right: r.right, bottom: r.bottom}));
		}
		let reached = false;
		for (const rect of rects) {
			const w = (rect.right - rect.left) / scale;
			const h = (rect.bottom - rect.top) / scale;
			if (w < 2 || h < 2) continue;
			const left = (rect.left - box.left) / scale;
			const top = (rect.top - box.top) / scale;
			if (left > width + reach || left + w < -reach || top > height + reach || top + h < -reach) continue;
			zones.push(clear ? {left, top, width: w, height: h, level: 0} : {left, top, width: w, height: h});
			reached = true;
		}
		if (reached) elements.push(element);
	}
	range.detach?.();
	return {zones, elements};
}

/** A short string for a list of zones and the look of the haze (its strength, its softening and the pixel ratio of the screen the canvas is drawn for), to tell whether anything moved by more than a couple of px. */
export function quietKey(zones: readonly GlyphQuietRect[], alpha: number, blur = GLYPH_HAZE_BLUR, ratio = 1): string {
	const r = (value: number) => Math.round(value / 2) * 2;
	return `${Math.round(alpha * 1000)}|${Math.round(blur * 10)}|${Math.round(ratio * 10)}|${zones.map(zone => `${r(zone.left)},${r(zone.top)},${r(zone.width)},${r(zone.height)},${zone.level ?? ""}`).join(";")}`;
}

/** The box the haze needs, in px from the top-left corner of the field: the zones that have haze (not the clear ones) grown by the pad and the feather (beyond it the haze is 0), within the field. Null when no zone has haze. */
export type HazeBounds = {x: number; y: number; width: number; height: number};

/**
 * The part of the field the bitmap of the haze has to cover. A hero panel is a screen and a half tall while its copy is a third of that, so the bitmap
 * is cut to this box (the shape is 0 outside it anyway); the box is whole texels so that the bitmap fits it exactly.
 */
export function hazeBounds(zones: readonly GlyphQuietRect[], width: number, height: number): HazeBounds | null {
	const reach = GLYPH_QUIET_PAD + GLYPH_QUIET_FEATHER;
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const zone of zones) {
		if (zone.level === 0) continue;
		left = Math.min(left, zone.left - reach);
		top = Math.min(top, zone.top - reach);
		right = Math.max(right, zone.left + zone.width + reach);
		bottom = Math.max(bottom, zone.top + zone.height + reach);
	}
	left = Math.max(0, Math.floor(left));
	top = Math.max(0, Math.floor(top));
	right = Math.min(width, Math.ceil(right));
	bottom = Math.min(height, Math.ceil(bottom));
	if (!(right - left >= 1) || !(bottom - top >= 1)) return null;
	return {x: left, y: top, width: right - left, height: bottom - top};
}

/** The most texels the shape of the haze may have: a larger box gets larger texels (the shape is smooth over 96 px, 4 px or 8 px per texel look the same). */
const MAX_SHAPE_TEXELS = 90000;
/** The most pixels the small bitmap of the characters may have: a larger box gets a larger texel (a softer haze, never a costlier one). */
const MAX_HAZE_PIXELS = 360000;
/** The most pixels the canvas the page shows may have: past it the canvas has fewer pixels than the device (and the compositor stretches it), which costs a little softness and nothing else. */
const MAX_CANVAS_PIXELS = 1500000;

/**
 * The bitmap of the haze: its box, the shape of the zones over it (0 to 1 per texel of `texel` px, `tw` by `th` of them, smooth), the small bitmap the characters are drawn on
 * (`bw` by `bh` pixels, one pixel per `blur` CSS px: the softening; `blur` is the asked-for value, 1.5 by default, grown only when the box is too large for `MAX_HAZE_PIXELS`)
 * and the canvas the page shows (`vw` by `vh` pixels, `scale` per CSS px: the device's own resolution, so the compositor shows it as it is, with no filter to run on every frame
 * of the page; the small bitmap is stretched onto it once per picture of the haze, which is where the blur comes from).
 */
export type HazeShape = {bounds: HazeBounds; texel: number; tw: number; th: number; shape: Float32Array; blur: number; bw: number; bh: number; scale: number; vw: number; vh: number};

/** The softening the CSS asks for, held between the limits: a texel of the bitmap is this many CSS px (1 is sharp). */
export function hazeBlur(value: number): number {
	return Number.isFinite(value) ? Math.min(GLYPH_HAZE_BLUR_MAX, Math.max(GLYPH_HAZE_BLUR_MIN, value)) : GLYPH_HAZE_BLUR;
}

/**
 * The shape of the haze over its box: `glyphQuietHaze` (strength 1) at the middle of every texel. It changes only when the zones move, so it is worked out
 * once per look; the characters are drawn at the size `blur` says and multiplied by it.
 */
export function hazeShape(bounds: HazeBounds, zones: readonly GlyphQuietRect[], blur: number = GLYPH_HAZE_BLUR, ratio = 1): HazeShape {
	const texel = Math.max(GLYPH_HAZE_SHAPE_TEXEL, Math.ceil(Math.sqrt((bounds.width * bounds.height) / MAX_SHAPE_TEXELS)));
	const tw = Math.max(1, Math.ceil(bounds.width / texel));
	const th = Math.max(1, Math.ceil(bounds.height / texel));
	const shape = new Float32Array(tw * th);
	for (let ty = 0; ty < th; ty++) {
		const y = bounds.y + (ty + 0.5) * texel;
		for (let tx = 0; tx < tw; tx++) shape[ty * tw + tx] = glyphQuietHaze(bounds.x + (tx + 0.5) * texel, y, zones, 1);
	}
	const area = bounds.width * bounds.height;
	const soft = Math.max(hazeBlur(blur), Math.sqrt(area / MAX_HAZE_PIXELS));
	// The canvas the page shows: the device's resolution, within the budget, and never below the small bitmap (it would show less than was drawn).
	const scale = Math.max(1 / soft, Math.min(Number.isFinite(ratio) && ratio > 0 ? ratio : 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, area))));
	return {
		bounds,
		texel,
		tw,
		th,
		shape,
		blur: soft,
		bw: Math.max(1, Math.ceil(bounds.width / soft)),
		bh: Math.max(1, Math.ceil(bounds.height / soft)),
		scale,
		vw: Math.max(1, Math.ceil(bounds.width * scale)),
		vh: Math.max(1, Math.ceil(bounds.height * scale)),
	};
}

/**
 * The shape of the haze as a canvas of its own (`tw` by `th`, the strength in the alpha channel: `255 * strength * shape`), which the bitmap of the characters is multiplied by
 * (`destination-in`, scaled over the box by the browser, smooth). Worked out once per look. Null where a canvas cannot be had.
 */
export function hazeShapeCanvas(haze: HazeShape, strength: number): HTMLCanvasElement | null {
	const canvas = document.createElement("canvas");
	canvas.width = haze.tw;
	canvas.height = haze.th;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	const image = ctx.createImageData(haze.tw, haze.th);
	for (let i = 0; i < haze.shape.length; i++) image.data[i * 4 + 3] = Math.round(255 * strength * haze.shape[i]!);
	ctx.putImageData(image, 0, 0);
	return canvas;
}

/** The size in px of one texel of the map: the share changes over 96 px at the quickest, so 4 px per texel is smooth after the browser scales it. */
const MAP_TEXEL = 4;
const MAX_MAP_TEXELS_X = 480;
const MAX_MAP_TEXELS_Y = 320;

/**
 * The map of the zones as a blob URL the caller revokes: a small PNG whose alpha is the share of the characters that remain at that place (1 where the field is
 * free, 0 under the copy: `glyphQuietShare` with level 0), one texel per 4 px, stretched over the box of the field. Nothing in the CSS paints with it (the characters
 * are thinned by cell, which costs the page nothing, and a mask over a layer that is repainted 22 times a second does); it is the same arithmetic as a picture,
 * set as `--glyph-quiet-mask` on the root for a product, a probe or a test that wants to know where the copy is. Resolves to null where a canvas or a blob is not available.
 */
export async function drawQuietMap(width: number, height: number, zones: readonly GlyphQuietRect[]): Promise<string | null> {
	const tw = Math.max(2, Math.min(MAX_MAP_TEXELS_X, Math.ceil(width / MAP_TEXEL)));
	const th = Math.max(2, Math.min(MAX_MAP_TEXELS_Y, Math.ceil(height / MAP_TEXEL)));
	const canvas = document.createElement("canvas");
	canvas.width = tw;
	canvas.height = th;
	const ctx = canvas.getContext("2d");
	if (!ctx || typeof canvas.toBlob !== "function" || typeof URL.createObjectURL !== "function") return null;
	const image = ctx.createImageData(tw, th);
	const cellW = width / tw;
	const cellH = height / th;
	for (let y = 0; y < th; y++) {
		const py = (y + 0.5) * cellH;
		for (let x = 0; x < tw; x++) image.data[(y * tw + x) * 4 + 3] = Math.round(255 * glyphQuietShare((x + 0.5) * cellW, py, zones, 0));
	}
	ctx.putImageData(image, 0, 0);
	return new Promise(resolve => canvas.toBlob(blob => resolve(blob ? URL.createObjectURL(blob) : null), "image/png"));
}

/** Reads `r g b` from a computed colour (`rgb()`, `rgba()` or `color(srgb ...)`), or null. */
export function readColour(value: string): [number, number, number] | null {
	const text = value.trim();
	const legacy = /^rgba?\(([^)]+)\)$/.exec(text);
	if (legacy) {
		const parts = legacy[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
		return parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite) ? [parts[0]!, parts[1]!, parts[2]!] : null;
	}
	const modern = /^color\(srgb ([^)]+)\)$/.exec(text);
	if (modern) {
		const parts = modern[1]!.split(/[\s/]+/).filter(Boolean).map(Number);
		return parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite) ? [Math.round(parts[0]! * 255), Math.round(parts[1]! * 255), Math.round(parts[2]! * 255)] : null;
	}
	return null;
}

/**
 * The darker muted tone that copy standing on the field takes (00.md 20.7): the hook `--glyph-copy-muted` of the product, or the ink 66% toward the ground (the plain muted tone of 00 is about 63%, so this is a shade darker, not a different grey).
 * Written as inline custom properties on every element that is a zone, because the stylesheet of a component cannot select an element it does not own;
 * the three are the roles of the muted text of 00 (`--a00-muted`, and the aliases `--a00-note` and `--a00-secondary`, which the theme resolves to a literal).
 * The mix is worked out here, from the `--a00-ink` and `--a00-ground` the zone element sees, and written as a plain `rgb()`: a computed `color-mix()` is
 * printed as `color(srgb ...)`, which a script that reads the colour of the text (a contrast probe, a test) has to know about, and a plain colour needs nothing.
 * Where a token is not a literal colour the mix is left to CSS (`color-mix`).
 */
export const COPY_ROLES = ["--a00-muted", "--a00-note", "--a00-secondary"] as const;
const COPY_INK_SHARE = 0.66;

/** `#rgb`, `#rrggbb`, `rgb()` or `rgba()` as 0-255 channels, or null (any other value: a `var()`, a `color-mix()`, a name). */
function literalColour(value: string): [number, number, number] | null {
	const text = value.trim();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
	if (hex) {
		const digits = hex[1]!.length === 3 ? hex[1]!.replace(/./g, "$&$&") : hex[1]!;
		return [parseInt(digits.slice(0, 2), 16), parseInt(digits.slice(2, 4), 16), parseInt(digits.slice(4, 6), 16)];
	}
	return text.startsWith("rgb") ? readColour(text) : null;
}

/** The value of `--a00-muted` for copy on the field, as the zone element sees its `--a00-ink` and `--a00-ground`. */
export function copyMuted(element: HTMLElement): string {
	const style = getComputedStyle(element);
	const ink = literalColour(style.getPropertyValue("--a00-ink") || "#181918");
	const ground = literalColour(style.getPropertyValue("--a00-ground") || "#f7f4e9");
	if (!ink || !ground) return `var(--glyph-copy-muted, color-mix(in srgb, var(--a00-ink, #181918) ${COPY_INK_SHARE * 100}%, var(--a00-ground, #f7f4e9)))`;
	const mixed = ink.map((value, i) => Math.round(value * COPY_INK_SHARE + ground[i]! * (1 - COPY_INK_SHARE)));
	return `var(--glyph-copy-muted, rgb(${mixed.join(", ")}))`;
}
