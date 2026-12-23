"use client";

import {useLayoutEffect, useRef} from "react";
import {clamp01, cubicBezier, liquidParts, setLiquid} from "./atmosphere-status-liquid";
import styles from "./atmosphere-status-screen.module.css";

/** One morph, from a letter to the next. The same time runs the width glide of the cell. */
export const MORPH = 300;

/**
 * What a morph does to a cell, always in the display face:
 * - `swap`: the letter melts into another one (the glyphs are stacked and cross-dissolve inside the melt);
 * - `same`: the letter melts into itself, a soft shimmer (a name that holds the same letter, or no name at all);
 * - `melt`: the letter melts away into nothing (the surplus cell of the longer word);
 * - `grow`: the letter swells out of nothing, from a droplet (the same cell, coming back).
 */
export type MorphKind = "swap" | "same" | "melt" | "grow";

/** When a running morph started, by its group: the exit reads it to carry on from where the morph is. */
export const morphClock = new WeakMap<SVGGElement, number>();

/**
 * The morphs that are running, by word: the loop starts a letter's turn by a timer and a morph ends on an
 * animation frame, so after a late frame the next letter could start before the last one has been told it is
 * over. A morph that starts first ends the ones of its word that are still running (they are at their last
 * frame by then), which keeps the filter on one letter at a time whatever the frame rate.
 */
const running = new WeakMap<Element, Set<() => void>>();

// Opacity and blur run on their own curves. The outgoing glyph keeps its ink long (ease-in) and the
// incoming one gains it early (ease-out), so for a moment both are there and the blurred union is solid
// enough for the threshold to weld it into one liquid shape. The blur envelope rises and falls on the
// symmetric curve of `--a00-ease-inout`.
const fadeOut = cubicBezier(0.4, 0, 1, 1);
const fadeIn = cubicBezier(0, 0, 0.6, 1);
const swell = cubicBezier(0.65, 0, 0.35, 1);
// A letter that melts away or grows back: the blur peaks early (a share `MELT_PEAK` of the morph) and then
// the threshold climbs (`erode`), so the melted shape shrinks to its thickest core, a droplet, and goes out
// with no grey ghost; a letter that grows plays the same backwards.
const MELT_PEAK = 0.5;
const MELT_ERODE_FROM = 0.3;
/** A letter that melts into itself reaches only this share of the full melt: a shimmer, not a change. */
const SHIMMER = 0.3;

/**
 * What a morph looks like at progress `p`: the blur envelope (0 crisp, 1 fully melted), the extra rise of the
 * alpha threshold (0 none, 1 everything goes out) and the two opacities.
 */
export type MorphState = {blur: number; erode: number; out: number; incoming: number};

/** Blur envelope of a letter that turns into another: 0 at both ends, 1 in the middle. */
const envelope = (p: number) => Math.sin(Math.PI * p);

function melting(p: number): MorphState {
	return {
		blur: swell(clamp01(p / MELT_PEAK)),
		// Slow at first, so a thin letter lingers as a blob and a thick one is still going at the end.
		erode: clamp01((p - MELT_ERODE_FROM) / (1 - MELT_ERODE_FROM)) ** 2,
		out: 1,
		incoming: 0,
	};
}

/** The whole morph as a function of progress: the driver and the exit (which carries a morph on) both read it. */
export function morphState(kind: MorphKind, p: number): MorphState {
	switch (kind) {
		case "swap":
			return {blur: envelope(p), erode: 0, out: 1 - fadeOut(p), incoming: fadeIn(p)};
		case "same":
			return {blur: SHIMMER * envelope(p), erode: 0, out: 1, incoming: 0};
		case "melt":
			return melting(p);
		case "grow": {
			const back = melting(1 - p);
			return {blur: back.blur, erode: back.erode, out: 0, incoming: 1};
		}
	}
}

type MorphProps = {
	/** Id of this cell's filter: unique on the page. */
	id: string;
	kind: MorphKind;
	/** The letter the morph starts from (null: it starts from nothing). */
	from: string | null;
	/** The letter it ends in (null: it ends in nothing). */
	to: string | null;
};

/**
 * The glyphs of one morph, stacked in the cell's SVG, and the SVG filter that melts them. Mounted anew
 * for every morph (the caller keys it by the morph count), so the driver below starts together with the
 * layers. A resting cell renders a plain `<text>` and no filter, so only the cell that morphs wears one.
 * The driver is one `requestAnimationFrame` chain that sets the filter, the filter attribute of the group and
 * both opacities straight on the DOM: no state, no timer to clean up after (the chain ends with the morph or
 * when the cell goes). Both glyphs are in the display face, so the melt between two letters is one shape
 * turning into another: the outgoing glyph drains while the incoming one fills in, inside the blur and the
 * threshold. A letter that goes (`melt`) or comes (`grow`) has one layer only.
 */
export function AtmosphereStatusMorph({id, kind, from, to}: MorphProps) {
	const group = useRef<SVGGElement | null>(null);
	const incoming = useRef<SVGTextElement | null>(null);
	const outgoing = useRef<SVGTextElement | null>(null);
	const filter = useRef<SVGFilterElement | null>(null);

	useLayoutEffect(() => {
		const g = group.current;
		const parts = liquidParts(filter.current);
		if (!g || !parts) return;
		const layerIn = incoming.current;
		const layerOut = outgoing.current;
		const size = parseFloat(getComputedStyle(g).fontSize) || 100;
		const start = performance.now();
		morphClock.set(g, start);
		const owner = g.closest("[data-status-word]") ?? g;
		const peers = running.get(owner) ?? new Set<() => void>();
		running.set(owner, peers);
		let frame = 0;
		const apply = (p: number) => {
			const state = morphState(kind, p);
			setLiquid(parts, state.blur, size, state.erode);
			layerOut?.setAttribute("opacity", state.out.toFixed(3));
			layerIn?.setAttribute("opacity", state.incoming.toFixed(3));
		};
		const done = () => {
			cancelAnimationFrame(frame);
			peers.delete(done);
			g.removeAttribute("filter");
			g.removeAttribute("data-active");
			layerOut?.setAttribute("opacity", "0");
			layerIn?.setAttribute("opacity", "1");
			morphClock.delete(g);
		};
		const step = () => {
			const p = Math.min(1, (performance.now() - start) / MORPH);
			if (p >= 1) {
				done();
				return;
			}
			apply(p);
			frame = requestAnimationFrame(step);
		};
		// Before the first paint: the filter is on and the layers are at their first frame.
		for (const other of [...peers]) other();
		peers.add(done);
		g.setAttribute("filter", `url(#${id})`);
		g.setAttribute("data-active", "true");
		apply(0);
		frame = requestAnimationFrame(step);
		return () => {
			// The cell was replaced (or the screen left) in the middle of a morph: nothing stays melted.
			cancelAnimationFrame(frame);
			peers.delete(done);
			g.removeAttribute("filter");
			g.removeAttribute("data-active");
			morphClock.delete(g);
		};
	}, [id, kind]);

	return (
		<g ref={group} data-status-morph="" data-kind={kind}>
			<defs>
				{/* The region is a share of the glyphs' box: wide enough for the blur of the peak. */}
				<filter
					ref={filter}
					id={id}
					x="-60%"
					y="-40%"
					width="220%"
					height="180%"
					colorInterpolationFilters="sRGB"
				>
					<feGaussianBlur in="SourceGraphic" stdDeviation="0" result="blur" />
					<feColorMatrix
						in="blur"
						type="matrix"
						values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"
						result="weld"
					/>
					<feGaussianBlur in="weld" stdDeviation="0" />
				</filter>
			</defs>
			{from === null ? null : (
				<text
					ref={outgoing}
					className={styles.glyph}
					data-status-glyph=""
					data-out=""
					x="50%"
					y="100%"
					opacity="1"
				>
					{from}
				</text>
			)}
			{to === null ? null : (
				<text
					ref={incoming}
					className={styles.glyph}
					data-status-glyph=""
					x="50%"
					y="100%"
					opacity="1"
				>
					{to}
				</text>
			)}
		</g>
	);
}

/** A resting letter: one crisp `<text>`, no filter. */
export function AtmosphereStatusGlyph({char}: {char: string}) {
	return (
		<text className={styles.glyph} data-status-glyph="" x="50%" y="100%">
			{char}
		</text>
	);
}
