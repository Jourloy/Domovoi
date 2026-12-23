"use client";
import {useEffect, useRef} from "react";
import {useAtmosphereMotion} from "../../use-atmosphere-motion";
import {cn} from "../../utils";
import {
	buildGraffiti,
	dabsDueAt,
	graffitiPaint,
	graffitiTones,
	sprayDabs,
	type GraffitiColor,
	type GraffitiFill,
	type GraffitiTag,
} from "./spray";
import styles from "./graffiti.module.css";

/** The default seed of the hand: it picks the little wobbles of the letters and which stroke ends run. Changing it changes the picture, never the look. */
const DEFAULT_SEED = 7;
/** The paint when no `--a00-spray` is set on the layer or above it (outside `AtmosphereTheme`), and when the value set there is not a colour: #c84bf5. */
const FALLBACK: GraffitiColor = [200, 75, 245];
/** What share of the panel must be on screen before the can starts. */
const START_SHARE = 0.3;
/**
 * The room the lettering may take, by the width of the panel. A wide panel keeps a margin around it and gets the full cloud of paint. A phone
 * lets the tag run to the edges and runs the lines steeper, but the panel is small and the wordmark is the name of the product, so the tag is
 * thinner there (a thinner stroke, about half the overspray), stands a little higher and leaves the foot of the panel and the lower part of the
 * wordmark readable. The width between (a tablet) takes the middle way.
 */
const WIDE: GraffitiFill = {x: 0.94, y: 0.88, slope: 1, brush: 1.8, grain: 1, centre: 0.5};
const MIDDLE: GraffitiFill = {x: 0.96, y: 0.8, slope: 1.1, brush: 1.9, grain: 0.7, centre: 0.47};
const NARROW: GraffitiFill = {x: 1, y: 0.76, slope: 1.22, brush: 1.9, grain: 0.55, centre: 0.46};
/** The widths (CSS px) from which a panel is `MIDDLE` and `WIDE`; below the first it is `NARROW`. The cell is 3 px from the first of them. */
const MIDDLE_FROM = 560;
const WIDE_FROM = 1000;

/** The one-cell canvas that turns a CSS colour of any syntax into bytes (made on first use, in an effect; `null` where there is no 2D canvas). */
let pixel: CanvasRenderingContext2D | null | undefined;

/**
 * A custom property as the sRGB bytes of its colour, or the fallback. The value is read from the layer (so a page sets it on any ancestor, or on
 * the layer itself), and the browser itself paints it on one cell of a canvas and the cell is read back: that works for every colour the browser
 * knows (hex, rgb, oklch, lab, color-mix in any space, a name) and gives the fallback for what is not a colour, and for an empty or a clear one.
 */
function resolveColor(host: HTMLElement, property: string, fallback: GraffitiColor): GraffitiColor {
	const value = getComputedStyle(host).getPropertyValue(property).trim();
	if (!value) return fallback;
	if (pixel === undefined) {
		const canvas = document.createElement("canvas");
		canvas.width = 1;
		canvas.height = 1;
		// The probe is read back on every reading (getImageData), so the browser is told to keep it in memory, not on the GPU.
		pixel = canvas.getContext("2d", {willReadFrequently: true});
	}
	if (!pixel) return fallback;
	pixel.clearRect(0, 0, 1, 1);
	// A value the canvas does not take leaves the old style in place, so the cell comes out as the fallback.
	pixel.fillStyle = `rgb(${fallback[0]} ${fallback[1]} ${fallback[2]})`;
	pixel.fillStyle = value;
	pixel.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
	return a === 0 ? fallback : [r!, g!, b!];
}

/** May the page move now? The pause of the layer and the reduced-motion preference, read from the page itself (00.md section 20.11). */
function mayMove(): boolean {
	return (
		!window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
		document.documentElement.getAttribute("data-a00-motion") !== "paused"
	);
}

type Play = {
	/** `idle`: not sprayed yet. `playing`: the can is moving. `done`: the tag stands as it is (until its box is hidden and shown again). */
	phase: "idle" | "playing" | "done";
	/** Milliseconds of the spray that have passed while the tag was on screen. */
	elapsed: number;
};

export type AtmosphereGraffitiProps = {
	/** The lines of the tag, in capitals (Cyrillic and `!` are in the alphabet of `glyphs.ts`; a character outside it is skipped). */
	lines: string[];
	/** Changes the little wobbles of the hand, never the look. Default 7. */
	seed?: number;
	className?: string;
};

/**
 * A hand-sprayed tag scrawled across a clean lockup ("Окна" edition of 00): an act of rebellion over a tidy panel, one per page. It is
 * decoration (`aria-hidden`, no pointer), so the page reads the same without it; the words say what the promise of the product says the other
 * way round.
 *
 * It is a pixel drawing (00.md section 9.1): a small canvas with one pixel per cell of the drawing, shown at a whole multiple of its size (2 or
 * 3 CSS pixels per cell) with `image-rendering: pixelated`, so the thick strokes are stairs of cells and the soft overspray is single grains, a
 * stipple that thins out from the rim of the stroke, never a gradient or a blur. The paint is three steps of one tone: the body, the lighter
 * middle of a fat stroke and the dark blob where the can stopped. The one colour is `--a00-spray` (the token of the theme, #c84bf5), read from
 * the layer, so a page sets another on the layer or on any element above it (any CSS colour; something that is not a colour gives the default),
 * and it is read again at every showing. The canvas is a little translucent, so what is below shows through where the tag crosses it.
 *
 * The lettering, the can and the drips are made by `spray.ts` from the text, the size of the grid and the seed (nothing random at run time),
 * so the server, a reload and every viewport see the same tag at its size, and the grid is scaled with the host.
 *
 * Motion: once per showing, when 30 per cent of the host is on screen, the tag is sprayed stroke by stroke in about two and a half seconds
 * (the dabs of the can come in the order of time, each throwing its overspray as it goes), and then it stands. It does not loop (00.md section
 * 20.11: one choreographed entrance, no endless cycle). A showing is a page view, and again each time the box of the tag is hidden and shown.
 * A visitor who scrolls away mid-drawing finds the tag finished when they come back. Under reduced motion and under the global pause the
 * finished tag is there at once. The frame loop runs only while the host is on screen and the tab is visible, and a frame that has no new dab
 * draws nothing. While it runs the layer carries `data-a00-spray="playing"`; it is not `data-a00-loop`, which counts the endless cycles.
 */
export function AtmosphereGraffiti({lines, seed = DEFAULT_SEED, className}: AtmosphereGraffitiProps) {
	const stage = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const play = useRef<Play>({phase: "idle", elapsed: 0});
	// The pause and the preference are read from the page inside the effect (the hook says `off` on the server and on the first render, which is
	// not the preference); the hook is here to run the effect again when either of them changes.
	const motion = useAtmosphereMotion();
	const text = lines.join("\n");

	useEffect(() => {
		const host = stage.current;
		const element = canvas.current;
		const context = element?.getContext("2d");
		if (!host || !element || !context) return;
		const state = play.current;
		const textLines = text.split("\n");
		let tag: GraffitiTag | null = null;
		let built = "";
		let levels = new Uint8Array(0);
		let image: ImageData | null = null;
		let color = FALLBACK;
		let tones = graffitiTones(color);
		// How many dabs are on the grid, and how many of them the canvas shows (-1: the canvas shows nothing of the grid, so the next showing paints).
		let applied = 0;
		let painted = -1;
		let frame = 0;
		let last = 0;
		let onScreen = false;

		/** Reads the paint again; true when the page has changed it since the last reading (the next showing paints in the new tones). */
		const refreshColor = () => {
			const next = resolveColor(host, "--a00-spray", FALLBACK);
			if (next[0] === color[0] && next[1] === color[1] && next[2] === color[2]) return false;
			color = next;
			tones = graffitiTones(next);
			painted = -1;
			return true;
		};
		/** Sizes the canvas in whole cells and makes the tag for that grid; false while the panel has no size (a hidden slot). */
		const fit = () => {
			const width = host.clientWidth;
			const height = host.clientHeight;
			const cell = width >= MIDDLE_FROM ? 3 : 2;
			const columns = Math.floor(width / cell);
			const gridRows = Math.floor(height / cell);
			if (columns < 24 || gridRows < 24) return false;
			const signature = `${columns}x${gridRows}@${cell}`;
			if (signature === built && tag) return true;
			built = signature;
			tag = buildGraffiti(textLines, columns, gridRows, seed, width >= WIDE_FROM ? WIDE : width >= MIDDLE_FROM ? MIDDLE : NARROW);
			element.width = columns;
			element.height = gridRows;
			element.style.width = `${columns * cell}px`;
			element.style.height = `${gridRows * cell}px`;
			levels = new Uint8Array(columns * gridRows);
			image = context.createImageData(columns, gridRows);
			applied = 0;
			painted = -1;
			refreshColor();
			return true;
		};
		/** Lays the dabs up to `count` on the grid and shows it; a frame with no new dab (a pause between strokes) paints nothing. */
		const show = (count: number) => {
			if (!tag || !image || count === painted) return;
			if (count > applied) {
				sprayDabs(levels, image.width, image.height, tag, applied, count, seed);
				applied = count;
			}
			graffitiPaint(image.data, levels, tones);
			context.putImageData(image, 0, 0);
			painted = count;
		};
		/** What the canvas shows for the state: all of it, the part that has been sprayed, or (before the first showing) nothing. */
		const render = () => {
			if (!tag) return;
			if (state.phase === "done") show(tag.dabs.length);
			else if (state.phase === "playing") show(dabsDueAt(tag, state.elapsed));
		};
		const stop = () => {
			window.cancelAnimationFrame(frame);
			frame = 0;
			last = 0;
			host.removeAttribute("data-a00-spray");
		};
		const step = (now: number) => {
			frame = 0;
			if (!tag) return;
			// A long frame (a tab that was slow) moves the can by no more than a few frames, so it never jumps across the tag.
			if (last) state.elapsed += Math.min(now - last, 80);
			last = now;
			if (state.elapsed >= tag.total) {
				state.phase = "done";
				stop();
				render();
				return;
			}
			render();
			frame = window.requestAnimationFrame(step);
		};
		/** Takes the tag back to before the first showing, with an empty canvas: the box was hidden, so the next showing is a new one. */
		const rewind = () => {
			if (state.phase === "idle") return;
			stop();
			state.phase = "idle";
			state.elapsed = 0;
			levels.fill(0);
			applied = 0;
			painted = -1;
			context.clearRect(0, 0, element.width, element.height);
		};
		/** Decides what the tag does now: stand finished, spray, or wait. */
		const sync = () => {
			stop();
			if (!tag) return;
			// A changed paint is shown at once: a tag that stands is painted again, and one that is being sprayed picks the tones up on its next frame.
			refreshColor();
			// Reduced motion and the pause: the finished tag at once.
			if (!mayMove()) state.phase = "done";
			// Away mid-drawing: finished, so the visitor does not find a half-sprayed tag.
			else if (state.phase === "playing" && !onScreen) state.phase = "done";
			if (state.phase === "done") {
				render();
				return;
			}
			if (!onScreen || document.hidden) {
				render();
				return;
			}
			if (state.phase === "idle") {
				state.phase = "playing";
				state.elapsed = 0;
				levels.fill(0);
				applied = 0;
				painted = -1;
			}
			host.setAttribute("data-a00-spray", "playing");
			frame = window.requestAnimationFrame(step);
		};

		if (fit()) render();
		const resize = new ResizeObserver(() => {
			if (fit()) {
				render();
				sync();
			} else if (host.clientWidth === 0 || host.clientHeight === 0) rewind();
		});
		resize.observe(host);
		const visibility = new IntersectionObserver(
			entries => {
				const entry = entries[entries.length - 1];
				// It starts when the share is on screen and runs until the panel is gone (between the two it keeps what it was).
				if (!entry?.isIntersecting) onScreen = false;
				else if (entry.intersectionRatio >= START_SHARE) onScreen = true;
				sync();
			},
			{threshold: [0, START_SHARE]}
		);
		visibility.observe(host);
		document.addEventListener("visibilitychange", sync);
		return () => {
			stop();
			resize.disconnect();
			visibility.disconnect();
			document.removeEventListener("visibilitychange", sync);
		};
	}, [motion, text, seed]);

	return (
		<div ref={stage} className={cn(styles.root, className)} data-slot="graffiti" aria-hidden="true">
			<canvas ref={canvas} className={styles.canvas} width={1} height={1} />
		</div>
	);
}
