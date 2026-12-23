"use client";

import {useEffect, useRef} from "react";
import {
	SVG_NS,
	clamp01,
	cubicBezier,
	liquidParts,
	setLiquid,
	type LiquidParts,
} from "./atmosphere-status-liquid";
import {MORPH, morphClock, morphState, type MorphKind} from "./atmosphere-status-morph";
import styles from "./atmosphere-status-screen.module.css";

/** Attribute the menus of the package carry on their top-level items (SidebarDock, SidebarMobileNav). */
export const DEFAULT_EXIT_TARGET = "[data-a00-nav-target]";

/** Timings of the exit, in milliseconds. */
export const EXIT = {
	/** Beat between two letters starting to melt. */
	stagger: 50,
	/** Short fade used when there is nowhere to go (no target, reduced motion). */
	fade: 250,
	/** The screen reports `onExited` at the latest after this, whatever the animation did. */
	safety: 2000,
	/** How long a missing target may still turn up (the page underneath is mounted in the same commit). */
	grace: 360,
	/** A menu item that swallowed a letter swells for this long (`data-a00-absorbing`). */
	gulp: 240,
	/** The ground recedes from the menu in this time at the start; the page stays covered everywhere else. */
	reveal: 220,
	/** The ground fades out in this time once the last strand has been swallowed (the CSS `ground` animation). */
	ground: 260,
} as const;

/**
 * The look of one strand. Times are milliseconds after the letter's own start, lengths are in em of the word
 * unless a name says px. The numbers are tuned by eye on the stand; the comments say what each moves.
 */
const LOOK = {
	/** The letter melts and contracts in place for this long; its own filter (blur in em at the end, the alpha
	 * threshold it falls to and the slope it rises to) follows the contraction... */
	melt: 150,
	meltBlur: 0.03,
	meltThreshold: 0.2,
	meltSlope: 18,
	meltErode: 0.6,
	/** ...it shrinks to this share of its height, a little less than the droplet it leaves, which is the share
	 * `droplet` of the cap height across and grows in between these moments; the melted glyph erodes away
	 * between these (the alpha threshold rises by `meltErode`). */
	contract: 0.16,
	droplet: 0.28,
	capHeight: 0.625,
	dropletRun: [15, 110],
	dissolve: [85, 135],
	/** The head leaves the droplet this long after the letter started... */
	lift: 70,
	/** ...and needs `base + perPx * length` ms to the target, within these limits. */
	travelBase: 240,
	travelPerPx: 0.34,
	travelMin: 380,
	travelMax: 650,
	/** The strand is at most this share of the way long (within these px) and, once the head is in, the tail needs `settle` ms to follow. */
	reach: [0.42, 130, 400],
	settle: 150,
	/** Half-width of the thread in px (share of the em, within limits) and radius of the head. */
	thread: [0.0075, 0.9, 1.5],
	head: [0.03, 2.4, 6.5],
	/** Share of the target (smaller side) the pool on it swells to, within px limits. */
	pool: [0.2, 6, 12],
	/** The bow of the path: its apex, as a share of its length. */
	bow: 0.085,
	/** The liquid is a little lighter than the resting letter: it reads as liquid, not as marker. */
	liquidOpacity: 0.88,
	/** Pad of the opening in the ground around the menu, px. */
	pad: 6,
} as const;

/** Mean frame time above which the exit lowers its quality (about 33 fps), over this many frames. */
const SLOW = 30;
const SLOW_FRAMES = 6;

const run = cubicBezier(0.45, 0, 0.25, 1);
const pull = cubicBezier(0.42, 0, 0.3, 1);
const appear = cubicBezier(0, 0, 0.3, 1);
const contract = cubicBezier(0.4, 0, 0.2, 1);
const smooth = (x: number) => {
	const c = clamp01(x);
	return c * c * (3 - 2 * c);
};
/** `[share, low, high]` of the em, in px: the share of the size, held between the limits. */
const within = ([share, low, high]: readonly [number, number, number], size: number) =>
	Math.min(high, Math.max(low, share * size));

type Point = {x: number; y: number};

const centre = (rect: DOMRect): Point => ({
	x: rect.left + rect.width / 2,
	y: rect.top + rect.height / 2,
});

/**
 * Visible targets in document order: laid out, inside the viewport and not hidden by CSS. Elements inside
 * the screen itself never count.
 */
export function collectTargets(selector: string, screen: Element | null): HTMLElement[] {
	let found: HTMLElement[];
	try {
		found = Array.from(document.querySelectorAll<HTMLElement>(selector));
	} catch {
		return [];
	}
	return found.filter(element => {
		if (screen?.contains(element)) return false;
		const rect = element.getBoundingClientRect();
		if (rect.width < 1 || rect.height < 1) return false;
		if (rect.right <= 0 || rect.bottom <= 0) return false;
		if (rect.left >= window.innerWidth || rect.top >= window.innerHeight) return false;
		if (typeof element.checkVisibility === "function") {
			return element.checkVisibility({visibilityProperty: true});
		}
		return true;
	});
}

/**
 * The target letter `index` of `letters` goes to. With targets enough, letter i takes target i. With
 * fewer targets than letters the letters are spread over the targets evenly, in order, so neighbouring
 * letters share neighbouring targets and none of the targets stays empty or collects the surplus: letter
 * i takes target `floor(i * targets / letters)`.
 */
export function exitTargetIndex(index: number, letters: number, targets: number): number {
	if (targets <= 0) return 0;
	if (targets >= letters) return Math.min(index, targets - 1);
	return Math.min(targets - 1, Math.floor((index * targets) / letters));
}

export type Suction = {
	/** Resolves when every strand has been swallowed and the ground has gone (also when the exit was cancelled). */
	finished: Promise<void>;
	/** Stops the animation, removes the overlay, gives the ground back and shows the word again. */
	cancel: () => void;
	/** Total time of the exit, from the first melting frame to the end of the ground's fade. */
	duration: number;
};

/**
 * A gentle arc from `from` to `to`, with a table of arc lengths to walk along it evenly. The bow always
 * leans to the same side of the way (the left of the direction of travel), so the strands of all letters
 * curve the same way, like a current.
 */
function makePath(from: Point, to: Point) {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const span = Math.hypot(dx, dy) || 1;
	const nx = -dy / span;
	const ny = dx / span;
	const control = {
		x: (from.x + to.x) / 2 + nx * span * LOOK.bow * 2,
		y: (from.y + to.y) / 2 + ny * span * LOOK.bow * 2,
	};
	const steps = 64;
	const points: Point[] = [];
	const along: number[] = [0];
	for (let k = 0; k <= steps; k++) {
		const t = k / steps;
		const u = 1 - t;
		points.push({
			x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
			y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
		});
		if (k > 0) {
			along.push(
				along[k - 1]! +
					Math.hypot(points[k]!.x - points[k - 1]!.x, points[k]!.y - points[k - 1]!.y)
			);
		}
	}
	const length = along[steps]!;
	return {
		length,
		/** The point `distance` px along the arc, and the direction of the arc there (radians). */
		at(distance: number) {
			const d = Math.min(length, Math.max(0, distance));
			let low = 0;
			let high = steps;
			while (high - low > 1) {
				const mid = (low + high) >> 1;
				if (along[mid]! <= d) low = mid;
				else high = mid;
			}
			const a = points[low]!;
			const b = points[high]!;
			const f = (d - along[low]!) / (along[high]! - along[low]! || 1);
			return {
				x: a.x + (b.x - a.x) * f,
				y: a.y + (b.y - a.y) * f,
				angle: Math.atan2(b.y - a.y, b.x - a.x),
			};
		},
	};
}

type Letter = {
	/** Moment the letter starts to melt, ms after the exit began. */
	start: number;
	/** Time from its start to the last of its strand swallowed, ms. */
	span: number;
	/** Time the head needs from the droplet to the target, ms. */
	travel: number;
	centre: Point;
	path: ReturnType<typeof makePath>;
	target: HTMLElement;
	/** Radii of the droplet, the thread, the head and the pool on the target, px. */
	droplet: number;
	thread: number;
	headRadius: number;
	pool: number;
	/** The group that wears the letter's own liquid filter (in the space of the screen, so the blur keeps its size)... */
	node: SVGGElement;
	/** ...and the group inside it that contracts the glyphs about their centre. */
	inner: SVGGElement;
	/** Id of the letter's own filter. */
	filterId: string;
	parts: LiquidParts;
	filtered: boolean;
	layers: {outgoing: SVGTextElement | null; incoming: SVGTextElement};
	/** A morph that was running when the exit began: where it was (0..1), or null. */
	carry: number | null;
	/** What kind of morph that was (the curves of the swap, the shimmer, the melt and the grow differ). */
	kind: MorphKind;
	/** The droplet the letter melts into, the strand drawn out of it (one tapered outline), its head, and the pool on the target. */
	reservoir: SVGCircleElement;
	strand: SVGPathElement;
	head: SVGCircleElement;
	pool_: SVGCircleElement;
	gulped: boolean;
	hidden: boolean;
	/** Quality dropped to the bottom: the glyph fades out instead of evaporating through its filter. */
	plain: boolean;
};

const FONT_PROPERTIES = [
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"font-kerning",
	"font-feature-settings",
	"font-variant-numeric",
	"font-synthesis",
	"letter-spacing",
	"text-transform",
] as const;

let counter = 0;

function svg<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string> = {}) {
	const element = document.createElementNS(SVG_NS, name);
	for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
	return element;
}

/** A filter with the three primitives `liquidParts` reads, in a region given in user units. */
function liquidFilter(id: string, region: {x: number; y: number; width: number; height: number}) {
	const filter = svg("filter", {
		id,
		filterUnits: "userSpaceOnUse",
		x: region.x.toFixed(1),
		y: region.y.toFixed(1),
		width: region.width.toFixed(1),
		height: region.height.toFixed(1),
		"color-interpolation-filters": "sRGB",
	});
	filter.append(
		svg("feGaussianBlur", {in: "SourceGraphic", stdDeviation: "0", result: "blur"}),
		svg("feColorMatrix", {
			in: "blur",
			type: "matrix",
			values: "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0",
			result: "weld",
		}),
		svg("feGaussianBlur", {in: "weld", stdDeviation: "0"})
	);
	return filter;
}

const f = (value: number) => value.toFixed(2);

/**
 * The filter of a melting letter at `p` (0: crisp, 1: a blob): like `setLiquid`, but the threshold falls so low
 * that a hair-thin stroke keeps its place while it thickens and merges, instead of being eaten before the
 * rest of the letter has melted. `erode` (0..1) then raises it again: the merged blob shrinks to nothing from
 * the outside in, inside the droplet that has grown around it, with no translucent ghost left.
 */
function setMelt(parts: LiquidParts, p: number, size: number, erode: number) {
	const k = 1 + (LOOK.meltSlope - 1) * p;
	const threshold = 0.5 - (0.5 - LOOK.meltThreshold) * smooth(p * 2) + erode * LOOK.meltErode;
	parts.blur.setAttribute("stdDeviation", (LOOK.meltBlur * size * p).toFixed(3));
	parts.matrix.setAttribute(
		"values",
		`1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 ${k.toFixed(3)} ${(0.5 - k * threshold).toFixed(3)}`
	);
	parts.smooth.setAttribute("stdDeviation", (0.7 * p).toFixed(3));
}

/** The opening in the ground around a menu, in px of the screen. */
type Hole = {x: number; y: number; w: number; h: number; r: number};

/** What counts as the holder of a menu: the plate or the bar its items sit on. */
const NAV_HOLDER = "nav, aside, [role='navigation']";

/**
 * The openings the ground recedes into at the start: the plate or bar that holds each target (the closest
 * `nav`, `aside` or navigation landmark, so the dock or the bottom bar shows whole), or the target itself when
 * it has no holder or the holder is as big as the screen. Overlapping openings are merged, because the
 * ground is cut with the even-odd rule.
 */
function navHoles(targets: HTMLElement[], origin: DOMRect): Hole[] {
	const holes: Hole[] = [];
	const seen = new Set<Element>();
	for (const target of targets) {
		let element: HTMLElement = target;
		const holder = target.closest<HTMLElement>(NAV_HOLDER);
		if (holder) {
			const box = holder.getBoundingClientRect();
			if (box.width * box.height < origin.width * origin.height * 0.5) element = holder;
		}
		if (seen.has(element)) continue;
		seen.add(element);
		const box = element.getBoundingClientRect();
		const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
		const left = Math.max(0, box.left - origin.left - LOOK.pad);
		const top = Math.max(0, box.top - origin.top - LOOK.pad);
		const right = Math.min(origin.width, box.right - origin.left + LOOK.pad);
		const bottom = Math.min(origin.height, box.bottom - origin.top + LOOK.pad);
		if (right - left < 1 || bottom - top < 1) continue;
		holes.push({x: left, y: top, w: right - left, h: bottom - top, r: radius > 0 ? radius + LOOK.pad : 0});
	}
	for (let again = true; again; ) {
		again = false;
		for (let i = 0; i < holes.length && !again; i++) {
			for (let j = i + 1; j < holes.length && !again; j++) {
				const a = holes[i]!;
				const b = holes[j]!;
				if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
					const x = Math.min(a.x, b.x);
					const y = Math.min(a.y, b.y);
					holes[i] = {
						x,
						y,
						w: Math.max(a.x + a.w, b.x + b.w) - x,
						h: Math.max(a.y + a.h, b.y + b.h) - y,
						r: Math.max(a.r, b.r),
					};
					holes.splice(j, 1);
					again = true;
				}
			}
		}
	}
	return holes;
}

/** `clip-path` that covers the screen but leaves the openings, each grown from its centre to `open` (0..1) of its size. */
function groundClip(width: number, height: number, holes: Hole[], open: number) {
	const n = (value: number) => value.toFixed(1);
	let d = `M0 0H${n(width)}V${n(height)}H0Z`;
	for (const hole of holes) {
		const w = hole.w * open;
		const h = hole.h * open;
		if (w < 1 || h < 1) continue;
		const x = hole.x + (hole.w - w) / 2;
		const y = hole.y + (hole.h - h) / 2;
		const r = Math.min(hole.r * open, w / 2, h / 2);
		d +=
			`M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}` +
			`V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}` +
			`H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}` +
			`V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`;
	}
	return `path(evenodd, "${d}")`;
}

/**
 * Sucks every visible letter of the word into a target of the menu, as a liquid. At the start one fixed,
 * pointer-blind SVG covers the viewport; each letter is copied into it exactly as it is on screen (same
 * place, face and size, a letter that is mid-morph carries its morph on) and the word itself is hidden in
 * the same frame, so nothing jumps. The ground of the screen stays opaque over the page, so the liquid never
 * crosses its content, but it recedes at once from the menu (the dock or the bottom bar): `screen` is cut
 * open around the plates that hold the targets, growing for `EXIT.reveal` ms. Then, one letter after another,
 * `EXIT.stagger` apart:
 *
 * 1. the letter melts where it stands and contracts: its own liquid filter (the one of the morph: blur and
 *    alpha threshold) rises while the glyph shrinks about its centre to a fifth of its height, and it hands
 *    over to a small round droplet that grows in the same place;
 * 2. a head leaves the droplet and runs along a gentle arc to the target, and behind it hangs ONE strand,
 *    a filled outline computed from the arc: a hair-thin thread, thicker at the head (a bead on a thread),
 *    a teardrop neck at the droplet while the tail is still attached; the droplet drains while the strand
 *    flows, then the tail lets go, tapers to a point and follows the head, never longer than a share of the
 *    way (a comet, not a line across the screen);
 * 3. at the target a small pool swells, the target gulps (`data-a00-absorbing`), and the pool is pulled in
 *    (its radius goes to zero) as the tail arrives, leaving nothing behind.
 *
 * Droplets, strands, heads and pools of all letters sit in ONE group that is a little lighter than the resting
 * ink (group opacity, so overlaps do not darken). The liquid is plain geometry, with no shared filter: the
 * outline and the circles are anti-aliased and smooth at any pixel ratio, and a blur-and-threshold filter over
 * the box of all strands (most of the screen) cost WebKit a dropped frame in four at 2x. Once the last
 * strand is in, the overlay goes and the ground fades out (`data-exit-ground`, the CSS `ground`
 * animation), which is the end of the exit. Moving parts are SVG attributes set by one `requestAnimationFrame`
 * chain, so the picture is the same in every engine and no CSS filter touches HTML. Returns null when there
 * is nothing to take.
 */
export function suckLetters(
	word: HTMLElement,
	targets: HTMLElement[],
	screen: HTMLElement | null = null
): Suction | null {
	if (targets.length === 0) return null;
	const style = getComputedStyle(word);
	const size = parseFloat(style.fontSize) || 100;
	const ink = style.color;
	const cells = Array.from(word.querySelectorAll<HTMLElement>("[data-status-cell][data-on='true']"));
	const sources = cells.flatMap(cell => {
		const glyphs = cell.querySelector<SVGSVGElement>("[data-status-glyphs]");
		if (!glyphs) return [];
		const rect = glyphs.getBoundingClientRect();
		return rect.width > 0.5 && rect.height > 0.5 ? [{glyphs, rect}] : [];
	});
	if (sources.length === 0) return null;

	const now = performance.now();
	const id = `st-exit-${++counter}`;
	const overlay = svg("svg", {
		"data-status-exit-overlay": "",
		"aria-hidden": "true",
		focusable: "false",
		overflow: "visible",
	});
	Object.assign(overlay.style, {
		position: "fixed",
		left: "0",
		top: "0",
		width: "100%",
		height: "100%",
		overflow: "visible",
		pointerEvents: "none",
		zIndex: "81",
	});
	const defs = svg("defs");
	const crisp = svg("g", {"data-status-exit-letters": ""});
	const goo = svg("g", {
		"data-status-exit-liquid": "",
		fill: ink,
		opacity: String(LOOK.liquidOpacity),
	});
	overlay.append(defs, crisp, goo);

	// The ground: the openings around the menu, relative to the screen.
	const origin = screen?.getBoundingClientRect() ?? null;
	const holes = screen && origin ? navHoles(targets, origin) : [];

	const dropletRadius = LOOK.droplet * LOOK.capHeight * 0.5 * size;

	const letters: Letter[] = sources
		.map(({glyphs, rect}, index): Letter | null => {
			const target = targets[exitTargetIndex(index, sources.length, targets.length)]!;
			const targetBox = target.getBoundingClientRect();
			const baseline = rect.bottom;
			const spot = {x: rect.left + rect.width / 2, y: baseline - size * 0.3125};
			const path = makePath(spot, centre(targetBox));
			const headRadius = within(LOOK.head, size);
			const pool = Math.min(
				LOOK.pool[2],
				Math.max(
					LOOK.pool[1],
					headRadius * 1.6,
					Math.min(targetBox.width, targetBox.height) * LOOK.pool[0]
				)
			);
			const travel = Math.min(
				LOOK.travelMax,
				Math.max(LOOK.travelMin, LOOK.travelBase + LOOK.travelPerPx * path.length)
			);

			// A morph that is running goes on in the copy, from where it is.
			const group = glyphs.querySelector<SVGGElement>("[data-status-morph]");
			const startedAt = group?.hasAttribute("data-active") ? morphClock.get(group) : undefined;
			const carry = startedAt === undefined ? null : clamp01((now - startedAt) / MORPH);
			const kind = (group?.dataset.kind as MorphKind | undefined) ?? "swap";

			const filterId = `${id}-${index}`;
			const filter = liquidFilter(filterId, {
				x: spot.x - size * 0.6,
				y: spot.y - size * 0.62,
				width: size * 1.2,
				height: size * 1.24,
			});
			defs.append(filter);
			const parts = liquidParts(filter)!;
			const inner = svg("g", {"data-status-exit-glyphs": ""});
			const node = svg("g", {
				"data-status-exit-letter": "",
				"data-index": String(index),
				"data-target": String(targets.indexOf(target)),
			});
			const copies = Array.from(
				glyphs.querySelectorAll<SVGTextElement>(
					carry === null ? "[data-status-glyph]:not([data-out])" : "[data-status-glyph]"
				)
			).map(source => {
				const copy = svg("text", {
					x: f(spot.x),
					y: f(baseline),
					"text-anchor": "middle",
					fill: ink,
				});
				const computed = getComputedStyle(source);
				for (const property of FONT_PROPERTIES) {
					copy.style.setProperty(property, computed.getPropertyValue(property));
				}
				copy.textContent = source.textContent;
				const opacity = source.getAttribute("opacity");
				if (opacity !== null) copy.setAttribute("opacity", opacity);
				if (source.hasAttribute("data-out")) copy.setAttribute("data-out", "");
				inner.append(copy);
				return copy;
			});
			const outgoing = copies.find(copy => copy.hasAttribute("data-out")) ?? null;
			const incoming = copies.find(copy => !copy.hasAttribute("data-out"));
			if (!incoming) {
				// Not a letter we can copy (no glyph in the cell): nothing to take from this cell.
				defs.removeChild(filter);
				return null;
			}
			node.append(inner);
			crisp.append(node);
			if (carry !== null) {
				node.setAttribute("filter", `url(#${filterId})`);
				{
					const state = morphState(kind, carry);
					setLiquid(parts, state.blur, size, state.erode);
				}
			}

			const reservoir = svg("circle", {
				"data-status-exit-reservoir": "",
				r: "0",
				cx: f(spot.x),
				cy: f(spot.y),
			});
			const strand = svg("path", {"data-status-exit-strand": "", d: ""});
			const head = svg("circle", {
				"data-status-exit-head": "",
				r: "0",
				cx: f(spot.x),
				cy: f(spot.y),
			});
			const pool_ = svg("circle", {
				"data-status-exit-pool": "",
				r: "0",
				cx: f(centre(targetBox).x),
				cy: f(centre(targetBox).y),
			});
			goo.append(reservoir, strand, head, pool_);

			return {
				start: Math.max(index * EXIT.stagger, carry === null ? 0 : (1 - carry) * MORPH),
				span: LOOK.lift + travel + LOOK.settle + 10,
				travel,
				centre: spot,
				path,
				target,
				droplet: dropletRadius,
				thread: within(LOOK.thread, size),
				headRadius,
				pool,
				node,
				inner,
				filterId,
				parts,
				filtered: carry !== null,
				layers: {outgoing, incoming},
				carry,
				kind,
				reservoir,
				strand,
				head,
				pool_,
				gulped: false,
				hidden: false,
				plain: false,
			};
		})
		.filter((letter): letter is Letter => letter !== null);
	if (letters.length === 0) return null;

	// The last strand is in at `absorbed`; the ground then fades for `EXIT.ground` ms, which is the end.
	const absorbed = Math.max(...letters.map(letter => letter.start + letter.span));
	const total = absorbed + EXIT.ground;
	const timers = new Map<HTMLElement, number>();
	let frame = 0;
	let ending = 0;
	let over = false;
	let resolve!: () => void;
	const finished = new Promise<void>(done => {
		resolve = done;
	});

	const gulp = (target: HTMLElement) => {
		window.clearTimeout(timers.get(target));
		target.classList.remove(styles.absorbing!);
		target.removeAttribute("data-a00-absorbing");
		// Reading the layout restarts the animation when the item is already swallowing.
		void target.offsetWidth;
		target.classList.add(styles.absorbing!);
		target.setAttribute("data-a00-absorbing", "");
		timers.set(
			target,
			window.setTimeout(() => {
				target.classList.remove(styles.absorbing!);
				target.removeAttribute("data-a00-absorbing");
				timers.delete(target);
			}, EXIT.gulp + 20)
		);
	};

	/**
	 * The strand as ONE outline: the centre line of the arc from `from` to `to` px along it, a half-width at
	 * every sample, the left edge forwards and the right edge back. The head is a circle of its own that
	 * closes the front, so the outline ends square at the head's centre.
	 */
	const outline = (
		letter: Letter,
		from: number,
		to: number,
		look: {thread: number; head: number; attached: number}
	) => {
		const length = to - from;
		if (length < 0.5) return "";
		const {path} = letter;
		const samples = Math.max(8, Math.min(56, Math.ceil(length / 10)));
		// The tail tapers to a point over this much of the strand, unless it is still held by the droplet.
		const taper = Math.max(1, Math.min(length * 0.35, size * 0.3));
		const bulgeLength = Math.max(1, look.head * 3.4);
		const neckLength = Math.max(1, letter.droplet * 1.8);
		const left: string[] = [];
		const right: string[] = [];
		for (let i = 0; i <= samples; i++) {
			const s = from + (length * i) / samples;
			const p = path.at(s);
			const behind = to - s;
			const tail = Math.pow((s - from) / length, 0.75) * smooth((s - from) / taper);
			const bulge = Math.exp(-((behind / bulgeLength) ** 2));
			const thread = look.thread * ((1 - look.attached) * tail + look.attached);
			// While the droplet still holds the tail it is drawn out into a teardrop: a neck that dies away over
			// about two droplet radii into the thread.
			const neck =
				look.attached * letter.droplet * 0.6 * Math.exp(-(((s - from) / neckLength) ** 2));
			const w = Math.max(thread * (1 - bulge) + look.head * bulge, neck);
			const nx = -Math.sin(p.angle);
			const ny = Math.cos(p.angle);
			left.push(`${f(p.x + nx * w)} ${f(p.y + ny * w)}`);
			right.push(`${f(p.x - nx * w)} ${f(p.y - ny * w)}`);
		}
		return `M${left.join("L")}L${right.reverse().join("L")}Z`;
	};

	/** Everything that moves, for the letter `letter` at `t` ms after the exit began. */
	const update = (letter: Letter, t: number) => {
		const {layers, parts, inner, node} = letter;
		// A morph that was running at the start finishes first, where the letter is.
		if (letter.carry !== null) {
			const p = clamp01(letter.carry + t / MORPH);
			if (p < 1) {
				const state = morphState(letter.kind, p);
				setLiquid(parts, state.blur, size, state.erode);
				layers.outgoing?.setAttribute("opacity", f(state.out));
				layers.incoming.setAttribute("opacity", f(state.incoming));
			} else {
				layers.outgoing?.remove();
				layers.incoming.removeAttribute("opacity");
				node.removeAttribute("filter");
				letter.filtered = false;
				letter.carry = null;
			}
		}
		const local = t - letter.start;
		if (local <= 0 || letter.carry !== null) return;

		const {path, travel} = letter;
		const length = path.length;

		// 1. The glyph melts where it stands, contracts about its centre and evaporates into the droplet.
		const melted = contract(local / LOOK.melt);
		const shrink = 1 - (1 - LOOK.contract) * melted;
		inner.setAttribute(
			"transform",
			`matrix(${shrink.toFixed(4)} 0 0 ${shrink.toFixed(4)} ${f(letter.centre.x * (1 - shrink))} ${f(letter.centre.y * (1 - shrink))})`
		);
		const [from_, to_] = LOOK.dissolve;
		const gone = smooth((local - from_) / (to_ - from_));
		if (melted > 0.002 && !letter.filtered && !letter.plain) {
			node.setAttribute("filter", `url(#${letter.filterId})`);
			letter.filtered = true;
		}
		if (gone >= 1) {
			if (!letter.hidden) {
				node.setAttribute("display", "none");
				letter.hidden = true;
			}
		} else {
			// The melted, contracted glyph hands over to the round droplet: a blob that is eroded inside it (a plain
			// fade when the filters are off).
			if (!letter.plain) setMelt(parts, melted, size, gone);
			else node.setAttribute("opacity", f(1 - gone));
		}

		// 2. The head runs to the target and the strand hangs behind it, at most `reach` long: the tail lets go
		// of the droplet once the head is that far, then follows the head, and after the head is in it is drawn
		// into the target. The droplet drains while the strand flows out of it.
		const [drop0, drop1] = LOOK.dropletRun;
		const [share, near, far] = LOOK.reach;
		const reach = Math.min(far, Math.max(near, length * share));
		const run_ = clamp01((local - LOOK.lift) / travel);
		const dh = length * run(run_);
		const free = Math.max(0, dh - reach);
		const home = clamp01((local - LOOK.lift - travel) / LOOK.settle);
		const dt = Math.min(dh, free + (length - free) * pull(home));
		const drained = smooth(dh / (reach * 0.9));
		const reservoir = Math.max(
			0,
			letter.droplet * appear(clamp01((local - drop0) / (drop1 - drop0))) * (1 - drained)
		);
		letter.reservoir.setAttribute("r", f(reservoir));
		// The strand grows out of the droplet and is gone, thinned to nothing, when the tail arrives.
		const born = smooth(dh / (letter.droplet * 1.1 + 1));
		const thin = 1 - smooth((home - 0.8) / 0.2);
		const scale = born * thin;
		const headRadius = letter.headRadius * scale;
		const head = path.at(dh);
		letter.strand.setAttribute(
			"d",
			scale > 0.01
				? outline(letter, dt, dh, {
						thread: letter.thread * scale,
						head: headRadius,
						attached: 1 - drained,
					})
				: ""
		);
		letter.head.setAttribute("cx", f(head.x));
		letter.head.setAttribute("cy", f(head.y));
		letter.head.setAttribute("r", f(headRadius));

		// 3. The pool swells on the target as the head arrives and is pulled in as the tail comes after it.
		const arrive = smooth((local - (LOOK.lift + travel - 90)) / 130);
		const pooled = Math.max(0, letter.pool * arrive * (1 - smooth((home - 0.25) / 0.7)));
		const end = path.at(length);
		letter.pool_.setAttribute("cx", f(end.x));
		letter.pool_.setAttribute("cy", f(end.y));
		letter.pool_.setAttribute("r", f(pooled));
		if (!letter.gulped && arrive >= 0.6) {
			letter.gulped = true;
			gulp(letter.target);
		}
	};

	const clearOverlay = () => {
		cancelAnimationFrame(frame);
		overlay.remove();
	};
	const clearGulps = () => {
		for (const [target, timer] of timers) {
			window.clearTimeout(timer);
			target.classList.remove(styles.absorbing!);
			target.removeAttribute("data-a00-absorbing");
		}
		timers.clear();
	};
	// The ground recedes from the menu: every opening grows from its centre to its full size.
	let opened = 0;
	const open = (t: number) => {
		if (!screen || !origin || holes.length === 0 || opened >= 1) return;
		opened = clamp01(t / EXIT.reveal);
		screen.style.clipPath = groundClip(origin.width, origin.height, holes, appear(opened));
	};
	// A slow engine or a very large screen: the letters' own filters cost by pixels, and a stutter is worse
	// than a plainer letter. When the last frames take over `SLOW` ms on average the filters go and the glyphs
	// only shrink and fade; the strands are plain outlines either way.
	const recent: number[] = [];
	let plain = false;
	let ticks = 0;
	let before = performance.now();
	const govern = (at: number) => {
		recent.push(at - before);
		before = at;
		if (recent.length > SLOW_FRAMES) recent.shift();
		ticks += 1;
		if (plain || ticks <= 4 || recent.length < SLOW_FRAMES) return;
		if (recent.reduce((sum, ms) => sum + ms, 0) / recent.length < SLOW) return;
		plain = true;
		for (const letter of letters) {
			letter.plain = true;
			letter.filtered = false;
			letter.node.removeAttribute("filter");
		}
	};
	const begin = performance.now();
	const tick = () => {
		if (over) return;
		govern(performance.now());
		const t = performance.now() - begin;
		if (t >= absorbed) {
			// Every strand is in: the overlay goes and the ground fades out, which is the end.
			clearOverlay();
			if (screen) {
				if (holes.length > 0 && origin) {
					screen.style.clipPath = groundClip(origin.width, origin.height, holes, 1);
				}
				screen.setAttribute("data-exit-ground", "fade");
			}
			ending = window.setTimeout(
				() => {
					over = true;
					resolve();
				},
				Math.max(0, total - t) + 30
			);
			return;
		}
		for (const letter of letters) update(letter, t);
		open(t);
		frame = requestAnimationFrame(tick);
	};

	// The same task: the letters are copied in place, the word stops being drawn, the first frame is on.
	document.body.append(overlay);
	word.dataset.exit = "suck";
	for (const letter of letters) update(letter, 0);
	frame = requestAnimationFrame(tick);

	return {
		finished,
		duration: total,
		cancel: () => {
			window.clearTimeout(ending);
			clearOverlay();
			clearGulps();
			screen?.style.removeProperty("clip-path");
			screen?.removeAttribute("data-exit-ground");
			delete word.dataset.exit;
			if (!over) {
				over = true;
				resolve();
			}
		},
	};
}

type FadeProps = {
	/** Called once, after the fade. */
	onExited?: () => void;
};

/**
 * The exit of an error screen, which has no word to take: the root fades in `EXIT.fade` ms, then
 * `onExited`. Rendered only while the screen is exiting.
 */
export function AtmosphereStatusExitFade({onExited}: FadeProps) {
	const ref = useRef<HTMLSpanElement | null>(null);
	const callback = useRef(onExited);
	useEffect(() => {
		callback.current = onExited;
	});
	useEffect(() => {
		const root = ref.current?.closest<HTMLElement>("[data-atmosphere-status]");
		root?.setAttribute("data-exit-mode", "fade");
		const timer = window.setTimeout(() => callback.current?.(), EXIT.fade + 30);
		return () => {
			window.clearTimeout(timer);
			root?.removeAttribute("data-exit-mode");
		};
	}, []);
	return <span ref={ref} hidden data-status-exit-fade="" />;
}
