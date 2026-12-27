"use client";

import {useEffect, useEffectEvent, type RefObject} from "react";
import {PauseIcon, PlayIcon} from "lucide-react";
import {setAtmosphereMotionPaused, useAtmosphereMotion} from "@jourloy/00/components";
import {t} from "@/lib/language";

export const clamp = (value: number, from = 0, to = 1) => Math.min(to, Math.max(from, value));
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;
/** The order in which the pixels of a 4 × 4 square change: a meeting of two colours in old games. */
export const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Calls `step` on every frame while the element is on screen. Under the pause and reduced motion it is never called. */
export function useLoop(element: RefObject<HTMLElement | null>, step: (dt: number, time: number) => void) {
	const motion = useAtmosphereMotion();
	const act = useEffectEvent(step);
	useEffect(() => {
		if (motion !== "run") return;
		let frame = 0;
		let last = 0;
		const beat = (now: number) => {
			frame = requestAnimationFrame(beat);
			const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
			last = now;
			act(dt, now / 1000);
		};
		const observer = new IntersectionObserver(
			([entry]) => {
				cancelAnimationFrame(frame);
				last = 0;
				if (entry.isIntersecting) frame = requestAnimationFrame(beat);
			},
			{rootMargin: "80px"}
		);
		observer.observe(element.current!);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [element, motion]);
}

/** Puts things in their final places when nothing moves by itself: at once and after a change of the window. */
export function useStill(place: () => void, dependency?: unknown) {
	const motion = useAtmosphereMotion();
	const act = useEffectEvent(place);
	useEffect(() => {
		if (motion === "run") return;
		const settle = () => act();
		settle();
		window.addEventListener("resize", settle);
		return () => window.removeEventListener("resize", settle);
	}, [motion, dependency]);
}

/**
 * A scene is whole in the HTML. `hide` takes it back while it is below the window, `play` runs it once when the reader comes to it.
 * Neither is called without motion.
 */
export function useEntrance(element: RefObject<HTMLElement | null>, hide: () => void, play: () => void, threshold = 0.3) {
	const motion = useAtmosphereMotion();
	const before = useEffectEvent(hide);
	const start = useEffectEvent(play);
	useEffect(() => {
		if (motion !== "run") return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.intersectionRatio >= threshold) {
					observer.disconnect();
					start();
				} else if (!entry.isIntersecting && entry.boundingClientRect.top > 0) before();
			},
			{threshold: [0, threshold]}
		);
		observer.observe(element.current!);
		return () => observer.disconnect();
	}, [element, motion, threshold]);
}

/** A squash, a jump and a landing. */
export function hop(element: Element | null | undefined) {
	element?.animate(
		[
			{transform: "none"},
			{transform: "scale(1.12, 0.84)", offset: 0.18},
			{transform: "translateY(-46%) scale(0.94, 1.08)", offset: 0.45},
			{transform: "scale(1.08, 0.92)", offset: 0.78},
			{transform: "none"},
		],
		{duration: 620, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)"}
	);
}

/** The pause button of a public page. The next page may have none, so everything moves again when the reader leaves. */
export function usePause() {
	const motion = useAtmosphereMotion();
	useEffect(
		() => () => {
			setAtmosphereMotionPaused(false);
		},
		[]
	);
	const paused = motion === "paused";
	const label = paused ? t("Resume animations") : t("Pause animations");
	return {off: motion === "off", Icon: paused ? PlayIcon : PauseIcon, props: {"aria-label": label, title: label, onClick: () => setAtmosphereMotionPaused(!paused)}};
}
