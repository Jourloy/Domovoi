"use client";

import {useEffect, useRef} from "react";
import {cn} from "../../utils";
import {paintAtmosphereDither, type AtmosphereDitherBlob, type AtmosphereDitherKind} from "./pattern";
import styles from "./dither.module.css";

/*
 * AtmosphereDither: a still texture of dots in three tones of one colour (00.md 9.1: pixel graphics are drawn in steps of the colour of the
 * product, no gradient, no soft edge), for the sky of a hero, the stipple under a scene, the ground of a band.
 *
 * A field is a grid of cells, and every cell is empty or one of three tones. The grid is drawn on a canvas that has one pixel per cell and is
 * scaled up by a whole number with `image-rendering: pixelated`, so a cell is a square of `cell` CSS pixels whatever the density of the
 * screen. The half tones are made the way old screens made them: an ordered (Bayer) dither, or a halftone dot that grows with the density.
 * Nothing is random: the pattern is a function of the cell, the seed and the size, so the server, a reload and a test see the same field.
 *
 * Colour: the field reads three custom properties of its root, `--dither-1` (the lightest tone), `--dither-2` and `--dither-3` (the darkest).
 * They default to the graphite ink of the surface and a product sets them from its signature, so the same field works on paper, on a tinted
 * band and inside an ink panel. Tones are translucent colours (`color-mix(... transparent)`), which lets the ground show through.
 *
 * Motion: none. The field is a still picture, a poster that is complete under the pause and under reduced motion alike. (A drifting field
 * would count as a motion cycle of the budget of 00.md 20.11.)
 */

export type AtmosphereDitherProps = {
	/** `clouds`: a sky that is thick at the top and thins out to nothing at the bottom. `stipple`: a dot grid with dense blobs. */
	kind: AtmosphereDitherKind;
	/** Changes the pattern, never the look. Default 1. */
	seed?: number;
	/** The side of one cell in CSS pixels, a whole number. Default 4. */
	cell?: number;
	/** The dense spots of a `stipple` field. Without them the field is only the dot grid. */
	blobs?: readonly AtmosphereDitherBlob[];
	/**
	 * Other spots for another layout: while the media query matches, these are drawn instead of `blobs` (a layout in which the spots would lie under
	 * the text). The field draws itself again when the query changes.
	 */
	altBlobs?: {media: string; blobs: readonly AtmosphereDitherBlob[]};
	className?: string;
};

/* ------------------------------------------------------------------------------------------------------------------ */
/* The canvas                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * The custom property of each tone and its default: the ink of the surface at 12, 26 and 52 per cent. The defaults live here and not in the
 * stylesheet, so a product can set `--dither-1`, `--dither-2` and `--dither-3` on the field or on any ancestor and the field reads them.
 */
const TONES = [
	["--dither-1", 12],
	["--dither-2", 26],
	["--dither-3", 52],
] as const;

/** The computed colours of the three tones: a probe element per tone, so `color-mix` and `var()` are resolved by the browser. */
function readTones(root: HTMLElement): string[] {
	const probes = TONES.map(([name, share]) => {
		const probe = document.createElement("span");
		probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;color:var(${name},color-mix(in srgb,var(--a00-ink,#181918) ${share}%,transparent))`;
		root.append(probe);
		return probe;
	});
	const colours = probes.map(probe => getComputedStyle(probe).color);
	for (const probe of probes) probe.remove();
	return colours;
}

/**
 * The field as a layer: it fills its box (the class that places it decides the box), draws itself after hydration and again whenever the box
 * changes size, and takes no pointer. It is decoration (`aria-hidden`), so the page reads the same without it.
 */
export function AtmosphereDither({
	kind,
	seed = 1,
	cell = 4,
	blobs,
	altBlobs,
	className,
}: AtmosphereDitherProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// The blobs arrive as a new array on every render of the parent; the effect depends on their content.
	const blobKey = JSON.stringify(blobs ?? []);
	const altKey = JSON.stringify(altBlobs ?? null);

	useEffect(() => {
		const root = rootRef.current;
		const canvas = canvasRef.current;
		if (!root || !canvas) return;
		const main: AtmosphereDitherBlob[] = JSON.parse(blobKey);
		const alt: {media: string; blobs: AtmosphereDitherBlob[]} | null = JSON.parse(altKey);
		const query = alt ? window.matchMedia(alt.media) : null;
		let frame = 0;
		let drawn = "";

		function draw() {
			frame = 0;
			if (!root || !canvas) return;
			const width = root.clientWidth;
			const height = root.clientHeight;
			// A field that is not shown (a hidden slot) has no box: it draws when it gets one.
			if (width === 0 || height === 0) return;
			const scale = window.devicePixelRatio || 1;
			// A cell is a whole number of device pixels, so every cell has the same size.
			const device = Math.max(1, Math.round(cell * scale));
			const cols = Math.ceil((width * scale) / device);
			const rows = Math.ceil((height * scale) / device);
			const other = Boolean(alt && query?.matches);
			const signature = `${cols}x${rows}@${device}${other ? "+alt" : ""}`;
			if (signature === drawn) return;
			drawn = signature;

			const levels = paintAtmosphereDither(kind, cols, rows, seed, other && alt ? alt.blobs : main);
			canvas.width = cols;
			canvas.height = rows;
			canvas.style.width = `${(cols * device) / scale}px`;
			canvas.style.height = `${(rows * device) / scale}px`;
			const context = canvas.getContext("2d");
			if (!context) return;
			context.clearRect(0, 0, cols, rows);
			const colours = readTones(root);
			for (let level = 1; level <= 3; level += 1) {
				context.fillStyle = colours[level - 1]!;
				context.beginPath();
				for (let y = 0; y < rows; y += 1) {
					let x = 0;
					while (x < cols) {
						if (levels[y * cols + x] !== level) {
							x += 1;
							continue;
						}
						let end = x + 1;
						while (end < cols && levels[y * cols + end] === level) end += 1;
						context.rect(x, y, end - x, 1);
						x = end;
					}
				}
				context.fill();
			}
			root.dataset.ready = "true";
		}

		const schedule = () => {
			if (!frame) frame = window.requestAnimationFrame(draw);
		};
		schedule();
		query?.addEventListener("change", schedule);
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
		observer?.observe(root);
		return () => {
			query?.removeEventListener("change", schedule);
			observer?.disconnect();
			window.cancelAnimationFrame(frame);
		};
	}, [kind, seed, cell, blobKey, altKey]);

	return (
		<div
			ref={rootRef}
			className={cn(styles.root, className)}
			data-slot="dither"
			data-kind={kind}
			aria-hidden="true"
		>
			<canvas ref={canvasRef} className={styles.canvas} />
		</div>
	);
}
