"use client";

import {useEffect, useMemo, useRef, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import {useAtmosphereMotion} from "../../use-atmosphere-motion";
import type {AtmosphereWirePart} from "./form";
import {lensFor, makeBuckets, paintWire, prepareWire, type WireLens} from "./wire";
import styles from "./wire-hero.module.css";

export type {AtmosphereWirePart} from "./form";

export type AtmosphereWireHeroClassNames = Partial<
	Record<"root" | "canvas" | "word" | "mark" | "text", string>
>;

export type AtmosphereWireHeroProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/**
	 * The form of the product on an integer lattice: `box`/`boxes`, `ramp`/`ramps`, `cut`/`cuts` (the `parts` of
	 * `assets-src/brand/geometry.json`, the file the static mark is drawn from).
	 */
	parts: readonly AtmosphereWirePart[];
	/**
	 * The name of the product, as in the header bar. Decorative here: the footer brand names the product for readers. Without it the form
	 * turns alone and `mark` is not drawn.
	 */
	wordmark?: string;
	/** The static line mark of the product, drawn left of the word. A node that fills a box (an inline SVG with `currentColor`). */
	mark?: ReactNode;
	/** Edges to leave out of the drawing, as `x,y,z|x,y,z` (the smaller end first). A form with a cut-away room drops the edges inside it. */
	dropEdges?: readonly string[];
	/** The cap on the height of the form as a share of the band's height; a tall form takes less. Default 1.25. */
	maxHeight?: number;
	/** The text that seeds the dash pattern, so the drawing is the same on every load. Default: the wordmark; a band without a word needs its own. */
	seed?: string;
	/** A tall form gets a taller band from 761 px of width. */
	tall?: boolean;
	classNames?: AtmosphereWireHeroClassNames;
};

/** One frame: the timer ticks ten times a second, the form turns one degree (36 s a turn), the shimmer clock runs a tenth of a second. */
const FRAME_MS = 100;
const STEP_DEG = 1;
/** The still pose of the poster (reduced motion) and the first frame: a three-quarter view at 32 degrees from the isometric one, shimmer frozen at T_REST. */
const REST_DEG = 32;
const T_REST = 11.3;
/** The cap height of Lora in em (700 of 1000 units): the mark is this tall (the same number as in the CSS module). */
const CAP_HEIGHT = 0.7;
/** The gap between the mark and the word, em. */
const MARK_GAP = 0.16;
/** How much of the width the row fills, and the least and most the word may take of the viewport (more on a phone). */
const FILL = 0.94;
const CAP_DESKTOP = 0.16;
const CAP_PHONE = 0.3;
const PHONE_MAX = 760;
const DPR_CAP = 2;

/** The colour the browser computes for a CSS expression, read through a probe that sits in the host. */
function resolveColor(host: HTMLElement, expression: string): string {
	const probe = document.createElement("span");
	probe.setAttribute("aria-hidden", "true");
	probe.style.color = expression;
	host.appendChild(probe);
	const value = getComputedStyle(probe).color;
	probe.remove();
	return value || "currentColor";
}

/** The width of the word at 100 px in the face the page draws it with, tightened and with lining figures. */
function measureWord(host: HTMLElement, word: HTMLElement, text: string): number {
	const probe = document.createElement("span");
	probe.setAttribute("aria-hidden", "true");
	Object.assign(probe.style, {
		position: "absolute",
		visibility: "hidden",
		whiteSpace: "nowrap",
		fontFamily: getComputedStyle(word).fontFamily,
		fontSize: "100px",
		fontWeight: "700",
		lineHeight: "1",
		letterSpacing: "-0.03em",
		fontVariantNumeric: "lining-nums",
	});
	probe.textContent = text;
	host.appendChild(probe);
	const width = probe.getBoundingClientRect().width;
	probe.remove();
	return width;
}

/**
 * A band for the top of a product footer: a large perspective wireframe of the product's form turns slowly behind a huge wordmark (00.md section
 * 20.14). The canvas is `aria-hidden` and so is the word with its mark: the footer's brand names the product.
 *
 * Motion: while the band is on screen, the tab is visible and the page may move, a timer (not a frame callback) turns the form one degree
 * ten times a second and the host carries `data-a00-loop="running"`; it is the one loop of the footer and counts in the budget of the layer.
 * Off screen, in a hidden tab and under the global pause it holds the frame it reached; under reduced motion it shows the still pose. The
 * server renders the word and the mark; the canvas paints its first frame on mount.
 */
export function AtmosphereWireHero({
	parts,
	wordmark,
	mark,
	dropEdges,
	maxHeight,
	seed,
	tall,
	classNames,
	className,
	...rest
}: AtmosphereWireHeroProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const wordRef = useRef<HTMLDivElement>(null);
	// Where the turn stands: kept outside the effect, so a pause or a change of state never makes it jump.
	const turn = useRef({deg: REST_DEG, time: T_REST});
	const motion = useAtmosphereMotion(rootRef);

	// The drawing depends on the content of the props, not on the identity of the arrays the caller passes.
	const key = JSON.stringify([parts, dropEdges ?? [], seed ?? wordmark ?? ""]);
	const prepared = useMemo(() => prepareWire(parts, seed ?? wordmark ?? "", dropEdges), [key]);
	const hasMark = Boolean(mark);

	useEffect(() => {
		const host = rootRef.current;
		const canvas = canvasRef.current;
		const word = wordRef.current;
		const context = canvas?.getContext("2d");
		if (!host || !canvas || !context) return;
		const buckets = makeBuckets();
		let lens: WireLens | null = null;
		let dpr = 1;
		let colors = {main: "currentColor", tint: "currentColor"};
		let onScreen = false;
		let timer = 0;
		let nextAt = 0;
		let dprQuery: MediaQueryList | null = null;
		let disposed = false;
		if (motion === "off") {
			turn.current.deg = REST_DEG;
			turn.current.time = T_REST;
		}

		/** Reads the two colours; true when either changed. */
		const readColors = () => {
			const main = resolveColor(host, "var(--wire-line, var(--a00-ink, currentColor))");
			const tint = resolveColor(host, "var(--wire-tint, var(--a00-signature, currentColor))");
			const changed = main !== colors.main || tint !== colors.tint;
			colors = {main, tint};
			return changed;
		};
		const paint = () => {
			if (lens)
				paintWire(
					context,
					prepared,
					lens,
					buckets,
					turn.current.deg,
					turn.current.time,
					dpr,
					colors.main,
					colors.tint
				);
		};
		/** The word fills the band less its padding, at most 16vw (30vw on a phone). */
		const fit = () => {
			const width = host.clientWidth;
			if (!width || !word || !wordmark) return;
			const style = getComputedStyle(host);
			const inner =
				width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
			const viewport = document.documentElement.clientWidth;
			const cap = (viewport <= PHONE_MAX ? CAP_PHONE : CAP_DESKTOP) * viewport;
			const row = measureWord(host, word, wordmark) + 100 * (hasMark ? CAP_HEIGHT + MARK_GAP : 0);
			if (row > 0)
				word.style.fontSize = `${Math.min(cap, (100 * FILL * inner) / row).toFixed(1)}px`;
		};
		const layout = () => {
			const width = host.clientWidth;
			const height = host.clientHeight;
			if (!width || !height) return;
			dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
			const w = Math.round(width * dpr);
			const h = Math.round(height * dpr);
			if (canvas.width !== w) canvas.width = w;
			if (canvas.height !== h) canvas.height = h;
			lens = lensFor(prepared, width, height, maxHeight);
			paint();
		};
		const relayout = () => {
			fit();
			layout();
		};

		const stop = () => {
			window.clearTimeout(timer);
			timer = 0;
			host.removeAttribute("data-a00-loop");
		};
		function tick() {
			turn.current.deg = (turn.current.deg + STEP_DEG) % 360;
			turn.current.time += FRAME_MS / 1000;
			paint();
			// The next frame is due a frame after the last one was due, so a late timer catches up and a turn stays 36 s; a long stall (a busy tab) is not caught up.
			const now = performance.now();
			nextAt += FRAME_MS;
			if (nextAt < now - 3 * FRAME_MS) nextAt = now;
			timer = window.setTimeout(tick, Math.max(0, nextAt - now));
		}
		const sync = () => {
			const running = motion === "run" && onScreen && !document.hidden;
			if (!running) return stop();
			if (timer) return;
			host.setAttribute("data-a00-loop", "running");
			nextAt = performance.now() + FRAME_MS;
			timer = window.setTimeout(tick, FRAME_MS);
		};

		readColors();
		relayout();
		const resize = new ResizeObserver(relayout);
		resize.observe(host);
		const visibility =
			typeof IntersectionObserver === "undefined"
				? null
				: new IntersectionObserver(entries => {
						onScreen = entries[entries.length - 1]?.isIntersecting ?? false;
						if (onScreen) paint();
						sync();
					});
		if (visibility) visibility.observe(host);
		else onScreen = true;
		sync();
		document.addEventListener("visibilitychange", sync);
		// The colours follow the theme: a change of the page's theme repaints the frame the band stands on.
		const recolor = () => {
			if (readColors()) paint();
		};
		const theme = new MutationObserver(recolor);
		theme.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});
		const scheme = window.matchMedia("(prefers-color-scheme: dark)");
		scheme.addEventListener("change", recolor);
		// A face that arrives late changes the width of the word.
		void document.fonts?.ready.then(() => {
			if (!disposed) relayout();
		});
		document.fonts?.addEventListener?.("loadingdone", relayout);
		// A move to a screen with another pixel ratio changes the size of the buffer.
		const watchDpr = () => {
			dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
			dprQuery.addEventListener("change", onDpr, {once: true});
		};
		const onDpr = () => {
			layout();
			watchDpr();
		};
		watchDpr();

		return () => {
			disposed = true;
			stop();
			resize.disconnect();
			visibility?.disconnect();
			theme.disconnect();
			scheme.removeEventListener("change", recolor);
			document.removeEventListener("visibilitychange", sync);
			document.fonts?.removeEventListener?.("loadingdone", relayout);
			dprQuery?.removeEventListener("change", onDpr);
		};
	}, [motion, prepared, maxHeight, wordmark, hasMark]);

	return (
		<div
			{...rest}
			ref={rootRef}
			className={cn(styles.root, classNames?.root, className)}
			data-slot="wire-hero"
			data-tall={tall ? "" : undefined}
		>
			<canvas
				ref={canvasRef}
				className={cn(styles.canvas, classNames?.canvas)}
				width={1}
				height={1}
				aria-hidden="true"
				data-slot="wire-hero-canvas"
			/>
			{wordmark ? (
				<div
					ref={wordRef}
					className={cn(styles.word, classNames?.word)}
					aria-hidden="true"
					data-slot="wire-hero-word"
				>
					{mark ? (
						<span className={cn(styles.mark, classNames?.mark)} data-slot="wire-hero-mark">
							{mark}
						</span>
					) : null}
					<span className={classNames?.text}>{wordmark}</span>
				</div>
			) : null}
		</div>
	);
}
