"use client";

import {useEffect, useRef, type CSSProperties, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import {
	WORDMARK_BASELINE,
	WORDMARK_LINING_FIGURES,
	WORDMARK_TRACKING,
	wordmarkInkEm,
	wordmarkInkLeftEm,
	wordmarkInkVerticalEm,
} from "../../wordmark-metrics";
import styles from "./wordmark.module.css";

export type AtmosphereWordmarkProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The name of the product, as in the header. */
	text: string;
	/**
	 * @deprecated No effect. The word is a faint watermark in the display face (Lora) that sits behind the content of a
	 * footer (it is not cut at the baseline); the prop stays so existing calls keep compiling.
	 */
	crop?: boolean | number;
};

/** The letter spacing of the word in em; the same value as in the CSS module (and in the server's estimate). */
const TRACKING = WORDMARK_TRACKING;
/** The size at which the word is measured. */
const PROBE = 200;
/** The length of the reference bar of the probe, px: an exact CSS size whose drawn width tells how far an ancestor scales the word. */
const REFERENCE = 200;
/** The largest size the fit may reach, so a one-letter word does not become a wall. */
const MAX_SIZE = 1600;

/** After this long without a measurement (a face that never reports itself loaded) the word is shown at the estimated size. */
const GIVE_UP_MS = 3000;

/**
 * The ink box of the word, measured at `PROBE` px: `left`: how far the ink reaches left of the origin of the first letter, px (negative
 * when it starts to the right of the origin: a side bearing); `width`: the drawn word with its tracking, px; `ascent`, `descent`: how far the
 * ink goes above and below the baseline, em; `baseline`: the baseline in a line box of 1 em, em.
 */
type Ink = {left: number; width: number; ascent: number; descent: number; baseline: number};

/**
 * What decides how the text of the word is set, copied from the page onto the probe of the measurement: the face and how it is
 * synthesised, kerning, ligatures, figures and capitals, the features and variations, the optical size and the rendering. The size and the
 * letter spacing are the probe's own.
 */
const TEXT_PROPERTIES = [
	"font-family",
	"font-weight",
	"font-style",
	"font-stretch",
	"font-kerning",
	"font-variant-ligatures",
	"font-variant-numeric",
	"font-variant-caps",
	"font-feature-settings",
	"font-variation-settings",
	"font-synthesis",
	"font-optical-sizing",
	"text-transform",
	"text-rendering",
] as const;

/** The figures that the lining table of the bundled face describes: the digits 0 to 9, in order. */
const FIGURES = Object.keys(WORDMARK_LINING_FIGURES);
/**
 * How far (em) the advance of a figure in the page may differ from the table and still be the lining figure of the bundled face. A
 * platform without subpixel positioning rounds an advance at `PROBE` px to a whole pixel (up to 0.0025 em); the figures of another face, or
 * the tabular ones of this one (`tnum`: the 1 is 0.244 em wider), differ from the table by more than that, so they still fail the check.
 */
const FIGURE_TOLERANCE = 0.004;

/**
 * The ink box of the word at `PROBE` px: where the first letter starts and how wide the drawn word is, with the tracking. Neither the DOM
 * nor the canvas gives all of it, so the box is put together from both:
 *
 * - the place of every letter, with the tracking, the kerning and the figures the page draws, from the DOM: a probe (a hidden block in the
 *   root, set like the word and at `PROBE` px) holds the text, and the pen of every code point is the left of its `Range` against the first. The
 *   figures cannot come from a canvas, which ignores `font-variant-numeric`: the word draws the lining figures the property asks for, and a
 *   canvas would measure whichever figures the face draws by default, which may be other ones;
 * - the ink of a letter against its own origin from the canvas (`actualBoundingBox*` of that letter alone: the DOM has no API for the ink of
 *   text). The tracking and the kerning are not needed there, they are already in the pens. Where the canvas reports the advance box
 *   instead of the ink (WebKit does, sideways), that is what the box gets, as before;
 * - the ink of a figure from the lining table of the face (`WORDMARK_LINING_FIGURES`, from its outlines), because the canvas draws the
 *   default figure whatever the DOM does. It is used only when the face is confirmed: the probe also holds the ten figures, and
 *   their advances must match the table. Another face, or one that does not draw lining figures, has its figures measured like letters.
 *
 * `getBoundingClientRect()` is the box after the CSS transforms of every ancestor, and the word is measured once, so a root under a scaled
 * ancestor at that moment (an entrance that scales, a scaled preview frame) would be fitted wrongly for good, where the canvas was immune. The
 * probe therefore holds a reference bar of an exact CSS width (`REFERENCE` px): its drawn width over that size is the scale the ancestors apply,
 * and every pen and every advance read from the probe is divided by it. A rotation is not undone: a bounding box of a rotated word is not a width.
 *
 * Returns null when the probe has no box (the word is not rendered: `display: none` above it, or scaled to nothing) or there is no ink to measure.
 */
function measureInk(text: string, word: HTMLElement, root: HTMLElement, canvas: HTMLCanvasElement): Ink | null {
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	const style = getComputedStyle(word);
	const chars = Array.from(text);
	if (chars.length === 0) return null;

	const probe = document.createElement("div");
	probe.setAttribute("aria-hidden", "true");
	for (const property of TEXT_PROPERTIES) probe.style.setProperty(property, style.getPropertyValue(property));
	Object.assign(probe.style, {
		position: "absolute",
		left: "0",
		top: "0",
		visibility: "hidden",
		pointerEvents: "none",
		fontSize: `${PROBE}px`,
		lineHeight: "normal",
		whiteSpace: "pre",
	});
	const block = (content: string, letterSpacing: string) => {
		const span = document.createElement("span");
		span.style.display = "block";
		span.style.width = "max-content";
		span.style.letterSpacing = letterSpacing;
		span.textContent = content;
		return span;
	};
	const line = block(text, `${TRACKING}em`);
	// The advances of the figures, untracked, only when the word has one.
	const figures = /[0-9]/.test(text) ? FIGURES.map(figure => block(figure, "0")) : [];
	// An element of an exact CSS size: how much of it the page draws is the scale of the ancestors.
	const reference = document.createElement("div");
	reference.style.width = `${REFERENCE}px`;
	reference.style.height = "0";
	probe.append(reference, line, ...figures);
	root.append(probe);
	let pens: number[] | null = null;
	let advances: number[] = [];
	try {
		const node = line.firstChild;
		const scale = reference.getBoundingClientRect().width / REFERENCE;
		if (node && line.getBoundingClientRect().width > 0 && scale > 0 && Number.isFinite(scale)) {
			const range = document.createRange();
			let offset = 0;
			const lefts = chars.map(char => {
				range.setStart(node, offset);
				range.setEnd(node, offset + char.length);
				offset += char.length;
				return range.getBoundingClientRect().left;
			});
			pens = lefts.map(left => (left - lefts[0]!) / scale);
			advances = figures.map(figure => figure.getBoundingClientRect().width / scale / PROBE);
		}
	} finally {
		probe.remove();
	}
	if (!pens) return null;
	const places = pens;
	// The lining figures of the bundled face are what the page draws, if all ten advances are those of the table.
	const lining =
		advances.length === FIGURES.length &&
		FIGURES.every((figure, i) => Math.abs(advances[i]! - WORDMARK_LINING_FIGURES[figure]!.advance) <= FIGURE_TOLERANCE);

	ctx.font = `${style.fontWeight} ${PROBE}px ${style.fontFamily}`;
	// The ink box is the union of the boxes of the letters, each at its pen: `left` is how far the ink reaches left of the origin of the first
	// letter (negative when it starts to the right of it), `right` how far it reaches right of it.
	let left = -Infinity;
	let right = -Infinity;
	let ascent = 0;
	let descent = 0;
	chars.forEach((char, i) => {
		if (/^\s$/.test(char)) return;
		const figure = lining ? WORDMARK_LINING_FIGURES[char] : undefined;
		let inkLeft: number;
		let inkRight: number;
		let above: number;
		let below: number;
		if (figure) {
			inkLeft = -figure.left * PROBE;
			inkRight = (figure.advance - figure.right) * PROBE;
			above = figure.above * PROBE;
			below = figure.below * PROBE;
		} else {
			const m = ctx.measureText(char);
			inkLeft = m.actualBoundingBoxLeft;
			inkRight = m.actualBoundingBoxRight;
			above = m.actualBoundingBoxAscent;
			below = m.actualBoundingBoxDescent;
		}
		// A glyph without ink (a mark that is not drawn) takes no part.
		if (inkLeft + inkRight <= 0 && above + below <= 0) return;
		left = Math.max(left, inkLeft - places[i]!);
		right = Math.max(right, places[i]! + inkRight);
		ascent = Math.max(ascent, above / PROBE);
		descent = Math.max(descent, below / PROBE);
	});
	// The baseline sits in a line box of 1 em where the face puts it: half of the leftover of the box above the ascent.
	const m = ctx.measureText(text);
	const fontAscent = m.fontBoundingBoxAscent ? m.fontBoundingBoxAscent / PROBE : 1.006;
	const fontDescent = m.fontBoundingBoxDescent ? m.fontBoundingBoxDescent / PROBE : 0.274;
	const baseline = (1 - (fontAscent + fontDescent)) / 2 + fontAscent;
	const width = left + right;
	return width > 0 && ascent + descent > 0 ? {left, width, ascent, descent, baseline} : null;
}

/**
 * The name of the product across the whole container (00.md section 20.8): the display face (Lora 700,
 * a little tight tracking) fitted so that the drawn word spans the container width exactly at every width, in ink at about 5% opacity: a texture,
 * not a headline. The footer sets it behind its columns (`AtmosphereFooter wordmark`), like the watermark of somivyn; on its own the
 * word is a block of the container's width whose height is the height of its ink, and the parent decides where it goes. Decorative
 * repetition of the brand: `aria-hidden`, the real name stays text elsewhere. Place it once, in the footer.
 *
 * Before the browser has measured the face, a CSS fallback sizes the word from the container (`cqi`) by an estimate of its
 * width from the advances of the face (`wordmarkInkEm`) and of its height from the letters (`wordmarkInkVerticalEm`), so the room it
 * takes is about right; the word is hidden until the measurement arrives (`data-fit="measured"`, or `"estimated"` after 3 s without
 * one), so nothing visibly jumps. A `ResizeObserver` then keeps the size exact. Print and forced colours do not show the box
 * (`display: none`). The word fades in once, when it first comes on screen (`data-in`), and drifts slower than the page while it scrolls.
 */
export function AtmosphereWordmark({text, crop, className, style, ...props}: AtmosphereWordmarkProps) {
	void crop;
	const rootRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const root = rootRef.current;
		const word = textRef.current;
		if (!root || !word) return;
		let alive = true;
		let ink: Ink | null = null;
		// The ink is the estimate (the give-up below), not a measurement: the observer re-applies it when the size of the root changes, and that must not
		// call it measured.
		let estimated = false;
		const probe = document.createElement("canvas");
		const apply = () => {
			const width = root.clientWidth;
			if (!ink || width <= 0) return;
			const size = Math.min(MAX_SIZE, (width / ink.width) * PROBE);
			root.style.setProperty("--wm-size", `${size}px`);
			// The first letter has a side bearing; moving the word by it puts the ink on the left edge.
			root.style.setProperty("--wm-shift", `${(ink.left / PROBE) * size}px`);
			// The line is as tall as the ink, and the word is lifted by the space above the ink (the baseline minus the ascent, em).
			root.style.setProperty("--wm-top", `${ink.baseline - ink.ascent}`);
			root.style.setProperty("--wm-ink", `${ink.ascent + ink.descent}`);
			root.dataset.fit = estimated ? "estimated" : "measured";
		};
		// One measurement at a time: a request that comes while one is under way (a face that arrives) runs once more when it is over.
		let measuring = false;
		let again = false;
		// The last measurement found the root without a box (it is not rendered): the next size the observer reports measures again.
		let blank = false;
		const measure = async () => {
			if (measuring) {
				again = true;
				return;
			}
			measuring = true;
			try {
				do {
					again = false;
					const style = getComputedStyle(word);
					try {
						await document.fonts.load(`${style.fontWeight} ${PROBE}px ${style.fontFamily}`, text);
					} catch {
						// An unavailable face is measured as its fallback.
					}
					if (!alive) return;
					const next = measureInk(text, word, root, probe);
					// A measurement that finds nothing keeps the ink there is (the estimate, or the last measurement).
					if (next) {
						ink = next;
						estimated = false;
					}
					blank = !next && root.getClientRects().length === 0;
					apply();
				} while (again);
			} finally {
				measuring = false;
			}
		};
		const observer = new ResizeObserver(() => {
			apply();
			if (blank && root.clientWidth > 0) void measure();
		});
		observer.observe(root);
		void measure();
		// A face that never reports itself loaded leaves the word at the estimate: show it rather than keep it hidden for good.
		const giveUp = window.setTimeout(() => {
			if (!alive || root.dataset.fit) return;
			// The estimate is written as if it were a measurement (the size, the shift and the ink box), so a parent that centres the box by it
			// (the footer) finds the centre of the letters; a face that arrives later replaces it.
			const vertical = wordmarkInkVerticalEm(text);
			ink = {left: -wordmarkInkLeftEm(text), width: wordmarkInkEm(text) * PROBE, ascent: vertical.ascent, descent: vertical.descent, baseline: WORDMARK_BASELINE};
			estimated = true;
			apply();
			root.dataset.fit = "estimated";
		}, GIVE_UP_MS);
		// A face that arrives later (swap) changes the width of the word: measure again.
		const onFonts = () => void measure();
		document.fonts.addEventListener?.("loadingdone", onFonts);
		// The first time the word is on screen it is marked (`data-in`): it fades in then, and stays. Without an observer it is there at once.
		const visibility =
			typeof IntersectionObserver === "undefined"
				? null
				: new IntersectionObserver(
						entries => {
							if (!entries.some(entry => entry.isIntersecting)) return;
							root.dataset.in = "";
							visibility?.disconnect();
						},
						{rootMargin: "0px 0px -10% 0px"}
					);
		if (visibility) visibility.observe(root);
		else root.dataset.in = "";
		return () => {
			alive = false;
			window.clearTimeout(giveUp);
			observer.disconnect();
			visibility?.disconnect();
			document.fonts.removeEventListener?.("loadingdone", onFonts);
			root.style.removeProperty("--wm-size");
			root.style.removeProperty("--wm-shift");
			root.style.removeProperty("--wm-top");
			root.style.removeProperty("--wm-ink");
			delete root.dataset.fit;
			delete root.dataset.in;
		};
	}, [text]);
	const vertical = wordmarkInkVerticalEm(text);
	const inline: CSSProperties & {"--wm-em"?: number; "--wm-est-top"?: number; "--wm-est-ink"?: number} = {...style};
	inline["--wm-em"] = Math.round(wordmarkInkEm(text) * 1000) / 1000;
	inline["--wm-est-top"] = Math.round((WORDMARK_BASELINE - vertical.ascent) * 1000) / 1000;
	inline["--wm-est-ink"] = Math.round((vertical.ascent + vertical.descent) * 1000) / 1000;
	return (
		<div
			{...props}
			ref={rootRef}
			aria-hidden="true"
			data-slot="wordmark"
			className={cn(styles.root, className)}
			style={inline}
		>
			<div className={styles.line}>
				<span ref={textRef} className={styles.text}>
					{text}
				</span>
			</div>
		</div>
	);
}
