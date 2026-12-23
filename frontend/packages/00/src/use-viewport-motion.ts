"use client";
import {useEffect, useRef, useState} from "react";

/** Final server frame; viewport enhancement pauses both finite and looping motion. */
export function useViewportMotion<T extends HTMLElement>(
	key: string | number,
	enabled = true,
	duration: number | null = 1300,
	delay = 0
) {
	const ref = useRef<T>(null);
	const [progress, setProgress] = useState(1);
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const media = matchMedia("(prefers-reduced-motion: reduce)");
		let frame = 0,
			elapsed = 0,
			last = 0,
			visible = false,
			finished = false;
		const milliseconds =
			duration === null ? null : Math.max(1, Number.isFinite(duration) ? duration : 1300);
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
			last = 0;
		};
		const tick = (time: number) => {
			if (last) elapsed += time - last;
			last = time;
			const raw = Math.min(
				1,
				Math.max(0, elapsed - Math.max(0, Number.isFinite(delay) ? delay : 0)) / milliseconds!
			);
			setProgress(1 - (1 - raw) ** 3);
			if (raw < 1) frame = requestAnimationFrame(tick);
			else {
				finished = true;
				element.dataset.a00Motion = "complete";
				stop();
			}
		};
		const update = () => {
			stop();
			if (!enabled || media.matches || !("IntersectionObserver" in window)) {
				finished = true;
				setProgress(1);
				element.dataset.a00Motion = media.matches ? "reduced" : "static";
			} else if (finished) element.dataset.a00Motion = "complete";
			else if (visible && !document.hidden) {
				element.dataset.a00Motion = "running";
				if (milliseconds !== null) frame = requestAnimationFrame(tick);
			} else element.dataset.a00Motion = elapsed ? "paused" : "waiting";
		};
		if (enabled && !media.matches && "IntersectionObserver" in window && milliseconds !== null)
			setProgress(0);
		const observer =
			"IntersectionObserver" in window
				? new IntersectionObserver(
						entries => {
							visible = entries.some(entry => entry.isIntersecting);
							update();
						},
						{threshold: 0.12}
					)
				: undefined;
		observer?.observe(element);
		media.addEventListener("change", update);
		document.addEventListener("visibilitychange", update);
		update();
		return () => {
			stop();
			observer?.disconnect();
			media.removeEventListener("change", update);
			document.removeEventListener("visibilitychange", update);
			delete element.dataset.a00Motion;
		};
	}, [key, enabled, duration, delay]);
	return {ref, progress};
}
