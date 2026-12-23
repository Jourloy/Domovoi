"use client";

import {useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode} from "react";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "../../motion-gate";
import {cn} from "../../utils";
import styles from "./marquee.module.css";

export type AtmosphereMarqueeProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The row: words, short phrases, logos' names. Plain content, not controls (a row that moves is hard to use). */
	children: ReactNode;
	/** Speed in px per second. Default 40: a word crosses a 1440 px screen in about half a minute. */
	speed?: number;
	/** `start` (default): the row moves toward the start of the line (to the left in a left-to-right page); `end`: the other way. */
	direction?: "start" | "end";
	/** The gap between items in px, also between the end of the row and its copy. Default 32. */
	gap?: number;
	/** Fade the two ends of the strip to transparent. Default true. */
	fade?: boolean;
	/** Stop while the pointer is over the strip (a fine pointer). Default true. Focus inside always stops it. Ignored when `hoverSpeed` is set. */
	pauseOnHover?: boolean;
	/**
	 * Speed in px per second while the pointer is over the strip, or over the card the strip is in (`hoverScope`): the row eases up to it
	 * (about a third of a second) and back, without a jump. Instead of stopping under the pointer: the row speeds up, as the languages
	 * of a tile do when you touch the tile. Needs a fine pointer, no reduced motion and no pause; without them the row keeps its speed.
	 * Focus inside still stops it. Default: not set.
	 */
	hoverSpeed?: number;
	/** What the pointer has to be over for `hoverSpeed`: `card` (default) the nearest card (`BentoCard`, `AtmosphereCard`, `Card`) or the strip itself when there is no card, `self` the strip. */
	hoverScope?: "card" | "self";
};

/** The cards a strip can take its hover from. */
const CARD_SCOPE = '[data-slot="bento-card"], [data-slot="atmosphere-card"], [data-slot="card"], [data-a00-cell]';

/** Never more copies than this: a row of one tiny item in a very wide strip is still cheap. */
const MAX_COPIES = 8;

/**
 * A seamless infinite ticker (00.md section 20.11): the row is rendered twice (more when it is shorter than the
 * strip) and slides by exactly one copy, so the loop has no seam. The copies after the first are `aria-hidden` and `inert`,
 * so a screen reader and the keyboard meet the row once. It stops under the mouse and while anything inside has focus, while
 * it is off screen (the motion runtime), and under the global pause (`data-a00-motion="paused"`: WCAG 2.2.2).
 *
 * Under reduced motion and in print the strip is a static row: the first copy only, wrapping onto as many lines as it needs, no
 * clipping, no fade. The row is content, so keep it to text.
 */
export function AtmosphereMarquee({
	children,
	speed = 40,
	direction = "start",
	gap = 32,
	fade = true,
	pauseOnHover = true,
	hoverSpeed,
	hoverScope = "card",
	className,
	style,
	...props
}: AtmosphereMarqueeProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const trackRef = useRef<HTMLDivElement>(null);
	const [copies, setCopies] = useState(2);
	useEffect(() => {
		const root = rootRef.current;
		const track = trackRef.current;
		const first = track?.firstElementChild;
		if (!root || !track || !first) return;
		let measured = false;
		const measure = () => {
			if (prefersReducedMotion()) {
				track.style.removeProperty("--marquee-duration");
				setCopies(2);
				measured = false;
				return;
			}
			const copy = first.getBoundingClientRect().width;
			const strip = root.getBoundingClientRect().width;
			if (copy <= 0 || strip <= 0) return;
			// The row has been sliding since the first paint of the server HTML (a stand-in of 40 s a copy, two copies); the first
			// measure gives it its true speed. The progress of the slide is kept across that change, so the row does not jump.
			const animation = measured ? undefined : track.getAnimations().find(item => (item as CSSAnimation).animationName !== undefined);
			const progress = animation?.effect?.getComputedTiming().progress;
			const share = typeof progress === "number" ? progress : null;
			setCopies(Math.max(2, Math.min(MAX_COPIES, Math.ceil(strip / copy) + 1)));
			const seconds = copy / Math.max(4, speed);
			track.style.setProperty("--marquee-duration", `${seconds.toFixed(2)}s`);
			if (animation && share !== null) {
				// Flush the new duration, then set the time that puts the slide at the same share of the copy as before.
				void getComputedStyle(track).animationDuration;
				animation.currentTime = share * seconds * 1000;
			}
			measured = true;
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(root);
		observer.observe(first);
		const unwatch = watchAtmosphereMotion(root, measure);
		return () => {
			observer.disconnect();
			unwatch();
		};
	}, [speed]);
	useEffect(() => {
		const root = rootRef.current;
		const track = trackRef.current;
		if (!root || !track || hoverSpeed === undefined || !Number.isFinite(hoverSpeed)) return;
		const scope = (hoverScope === "card" ? root.closest(CARD_SCOPE) : null) ?? root;
		const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
		let rate = 1;
		let target = 1;
		let frame = 0;
		const running = () => track.getAnimations().find(item => item instanceof CSSAnimation);
		const step = () => {
			frame = 0;
			rate += (target - rate) * 0.16;
			if (Math.abs(target - rate) < 0.01) rate = target;
			running()?.updatePlaybackRate(rate);
			if (rate !== target) frame = requestAnimationFrame(step);
		};
		const aim = (next: number) => {
			target = next;
			if (!frame) frame = requestAnimationFrame(step);
		};
		const enter = (event: PointerEvent) => {
			if (event.pointerType === "touch" || !fine.matches) return;
			if (prefersReducedMotion() || isAtmosphereMotionPaused(root)) return;
			aim(Math.max(0.1, hoverSpeed / Math.max(4, speed)));
		};
		const leave = () => aim(1);
		scope.addEventListener("pointerenter", enter as EventListener);
		scope.addEventListener("pointerleave", leave);
		return () => {
			scope.removeEventListener("pointerenter", enter as EventListener);
			scope.removeEventListener("pointerleave", leave);
			if (frame) cancelAnimationFrame(frame);
			running()?.updatePlaybackRate(1);
		};
	}, [hoverSpeed, hoverScope, speed]);
	const inline: CSSProperties & {"--marquee-gap"?: string; "--marquee-copies"?: number} = {...style};
	inline["--marquee-gap"] = `${Math.max(0, gap)}px`;
	inline["--marquee-copies"] = copies;
	const labelled = props["aria-label"] || props["aria-labelledby"];
	return (
		<div
			role={labelled ? "group" : undefined}
			{...props}
			ref={rootRef}
			data-slot="marquee"
			data-direction={direction}
			data-fade={fade ? "" : undefined}
			data-pause-hover={pauseOnHover && hoverSpeed === undefined ? "" : undefined}
			data-hover-speed={hoverSpeed !== undefined ? "" : undefined}
			className={cn(styles.root, className)}
			style={inline}
		>
			<div ref={trackRef} className={styles.track}>
				{Array.from({length: copies}, (_, index) => (
					<div
						key={index}
						className={styles.copy}
						aria-hidden={index > 0 ? true : undefined}
						inert={index > 0 ? true : undefined}
					>
						{children}
					</div>
				))}
			</div>
		</div>
	);
}
