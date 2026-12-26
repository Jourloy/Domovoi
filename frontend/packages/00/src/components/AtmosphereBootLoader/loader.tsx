"use client";

import {useEffect, useRef, useState, type ReactNode} from "react";
import {cn} from "../../utils";
import {AtmosphereWindow} from "../AtmosphereWindow";
import {ATMOSPHERE_BOOT_HOLD_ATTRIBUTE} from "./hold";
import styles from "./boot-loader.module.css";
import {uiText} from "../../locale";

/*
 * AtmosphereBootLoader: on a full load of the page a small window with the name and the version of the product stands over a screen of dots,
 * says what it is loading and counts a striped bar to 100%, then the screen fades and the page is there. It takes about a second, never stops a
 * click (the overlay takes no pointer), and it is not shown at all under reduced motion or under the pause of the layer. A client navigation
 * into the page does not play it (`play="document"`): the loader belongs to the document that the server sent, so it plays when it finds its own
 * cover in the document at the first render (the hydration of a full load), and a page that the browser builds on the client has no cover to find.
 *
 * The server prints the window with the bar at zero, so the first paint already has the cover and the page never shows for a moment and goes
 * away. The script drives the bar and the figure directly on the DOM (a custom property and a text node), without a render per step. Without a
 * script a CSS animation of the cover fades it after 2.6 s, so it can never stay on the page (`boot-loader.module.css`).
 */

/** The run of the bar as [time in ms, percent]: linear between the points, with one stall at 40%, as a real boot has. */
const CURVE: readonly (readonly [number, number])[] = [
	[0, 0],
	[120, 0],
	[300, 20],
	[440, 40],
	[600, 40],
	[740, 65],
	[860, 85],
	[960, 100],
];
const CURVE_DURATION = CURVE[CURVE.length - 1]![0];
/** The bar moves in steps of this many percent, like the cells of an old progress bar. */
const STEP = 5;
/** How long the full bar stays before the screen fades, and the fade, ms. */
const HOLD = 120;
const FADE = 240;

/** The percent that the bar shows `time` ms after the start, for a run that takes `duration` ms. */
function progress(time: number, duration: number) {
	const t = (time * CURVE_DURATION) / duration;
	if (t >= CURVE_DURATION) return 100;
	for (let index = 1; index < CURVE.length; index += 1) {
		const [end, to] = CURVE[index]!;
		if (t <= end) {
			const [start, from] = CURVE[index - 1]!;
			const value = from + ((to - from) * (t - start)) / (end - start);
			return Math.min(100, Math.floor(value / STEP) * STEP);
		}
	}
	return 100;
}

/** No loader for a visitor who asked for less motion or paused the layer. */
function quiet() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.getAttribute("data-a00-motion") === "paused"
	);
}

/** Takes the hold off the entrance of the first screen (written by `AtmosphereBootScript`) so the animations of the page start. */
function releaseHold() {
	const html = document.documentElement;
	if (html.getAttribute(ATMOSPHERE_BOOT_HOLD_ATTRIBUTE) === "boot") html.removeAttribute(ATMOSPHERE_BOOT_HOLD_ATTRIBUTE);
}

type Phase = "run" | "out" | "gone";

/** The server prints the cover; the hydration of that document finds it. A client navigation into the page builds the page without it. */
const COVER = '[data-slot="boot-loader"]';

export type AtmosphereBootLoaderProps = {
	/** The name and the version of the product in the tab of the window: «Ритм 1.0». */
	title: string;
	/** What the loader says it is doing. Default «Загрузка…». */
	label?: ReactNode;
	/** The second, dimmer line under it: what is being loaded («Заказы, каналы»). */
	hint?: ReactNode;
	/** The pixel mark of the product before the lines, 32 px square (a pixel drawing, 00.md 9.1). */
	mark?: ReactNode;
	/**
	 * When it plays. `document` (default): on a full load of the page only, a client navigation into the page does not play it. `mount`: every
	 * time the component mounts.
	 */
	play?: "document" | "mount";
	/** The run of the bar, ms, from 300 to 2000. Default 960. */
	duration?: number;
	/**
	 * `false` (default): the cover is fixed over the whole window. `true`: the cover fills the nearest positioned ancestor (a preview box, a
	 * frame of a demo), and the hold of the first screen is not used.
	 */
	contained?: boolean;
	className?: string;
};

/** The boot window of a product: see the comment above. A client component; the cover is part of the server HTML. */
export function AtmosphereBootLoader({
	title,
	label = uiText("Загрузка…"),
	hint,
	mark,
	play = "document",
	duration = 960,
	contained = false,
	className,
}: AtmosphereBootLoaderProps) {
	// The server and the hydration of a full load start from `run` (the cover is in the document); a client navigation starts from `gone`.
	const [phase, setPhase] = useState<Phase>(() =>
		play === "mount" || typeof document === "undefined" || document.querySelector(COVER) ? "run" : "gone"
	);
	const rootRef = useRef<HTMLDivElement>(null);
	const percentRef = useRef<HTMLSpanElement>(null);
	const live = phase !== "gone";
	const run = Math.min(2000, Math.max(300, duration));

	// The first screen waits under the cover; it is let go as the cover starts to fade, and at once if the loader stops for any other reason.
	useEffect(() => {
		if (phase !== "run" && !contained) releaseHold();
	}, [phase, contained]);

	useEffect(() => {
		if (!live) return;
		if (quiet()) {
			setPhase("gone");
			return;
		}
		const root = rootRef.current;
		const percent = percentRef.current;
		if (!root || !percent) return;
		let frame = 0;
		let timer = 0;
		let shown = -1;
		const paint = (value: number) => {
			shown = value;
			root.style.setProperty("--p", String(value));
			percent.textContent = `${value}%`;
		};
		paint(0);
		const start = performance.now();
		const tick = (now: number) => {
			const value = progress(now - start, run);
			if (value !== shown) paint(value);
			if (value < 100) {
				frame = window.requestAnimationFrame(tick);
				return;
			}
			timer = window.setTimeout(() => {
				setPhase("out");
				timer = window.setTimeout(() => setPhase("gone"), FADE);
			}, HOLD);
		};
		frame = window.requestAnimationFrame(tick);
		// The pause pressed while the loader runs takes it away at once.
		const watcher = new MutationObserver(() => {
			if (quiet()) setPhase("gone");
		});
		watcher.observe(document.documentElement, {attributes: true, attributeFilter: ["data-a00-motion"]});
		return () => {
			window.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
			watcher.disconnect();
		};
	}, [live, run]);

	if (phase === "gone") return null;

	return (
		<div
			ref={rootRef}
			className={cn(styles.overlay, className)}
			data-slot="boot-loader"
			data-phase={phase}
			data-contained={contained ? "true" : "false"}
			data-a00-enter="none"
			aria-hidden="true"
		>
			<AtmosphereWindow as="div" title={title} padded className={styles.window}>
				<div className={styles.head}>
					{mark ? <span className={styles.mark}>{mark}</span> : null}
					<div className={styles.lines}>
						<span className={styles.line}>{label}</span>
						{hint ? <span className={styles.hint}>{hint}</span> : null}
					</div>
				</div>
				<div className={styles.meter}>
					<div className={styles.track}>
						<div className={styles.fill} />
					</div>
					<span ref={percentRef} className={styles.percent}>
						0%
					</span>
				</div>
			</AtmosphereWindow>
		</div>
	);
}
