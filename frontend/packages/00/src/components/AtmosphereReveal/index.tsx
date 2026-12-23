"use client";

import {createElement, useEffect, useRef, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import type {AtmosphereStyle} from "../AtmosphereTheme";
import styles from "./atmosphere-reveal.module.css";

export type AtmosphereRevealProps = HTMLAttributes<HTMLElement> & {
	as?: "div" | "span";
	effect?:
		| "rise"
		| "card"
		| "focus"
		| "wipe"
		| "atmosphere"
		| "word"
		| "button"
		| "spawn"
		| "whip"
		| "figure"
		| "none";
	delay?: number;
	duration?: number;
	once?: boolean;
	disabled?: boolean;
	shimmer?: boolean;
};

/**
 * An entrance that starts with the first paint, not with the script (00.md section 11.4).
 *
 * The server writes `data-reveal="playing"`: the entrance is a CSS animation that begins when the browser first draws the element
 * (a start state of opacity 0 for the length of its delay, then the entrance, then the final look, all by the stylesheet), so the
 * hero is never painted whole, hidden by the script and played again. The script only gates it: once the page is alive, an element
 * in view stays as it is (`playing` is the same attribute the server wrote, so the running animation is not touched), an element out
 * of view waits (`waiting`) and plays when the reader comes to it, and the pages the script never reaches (no JS, a broken bundle,
 * a crawler) still end with the content in its final look, because the animation is the stylesheet's own and finite. Reduced motion,
 * `disabled` and a printed page show the final look from the first paint. Content is always in the DOM.
 */
export function AtmosphereReveal({
	as = "div",
	effect = "rise",
	delay = 0,
	duration,
	once = true,
	disabled = false,
	shimmer = false,
	className,
	style,
	children,
	...props
}: AtmosphereRevealProps) {
	const ref = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const media = window.matchMedia("(prefers-reduced-motion: reduce)");
		let observer: IntersectionObserver | undefined;
		let played = false;
		function show() {
			element!.dataset.reveal = "shown";
		}
		function configure() {
			observer?.disconnect();
			observer = undefined;
			if (disabled || media.matches || !("IntersectionObserver" in window)) {
				show();
				element!.dataset.inView = "false";
				return;
			}
			// A tab that opens in the background keeps what the server wrote: the entrance runs on its own clock, and the
			// reader finds it in its final look (a `shown` step here would be painted whole, then hidden, then played).
			if (document.hidden) {
				element!.dataset.inView = "false";
				return;
			}
			// The state the server wrote (`playing`) or the one left by an earlier run is kept until the observer has an answer:
			// both `playing` and `waiting` start from the same hidden frame, so nothing is painted in between.
			observer = new IntersectionObserver(
				entries => {
					const entry = entries[0];
					if (!entry) return;
					element!.dataset.inView = String(entry.isIntersecting);
					if (entry.isIntersecting) {
						if (element!.contains(document.activeElement)) {
							show();
							played = true;
						} else if (!once || !played) {
							element!.dataset.reveal = "playing";
							played = true;
						}
					} else if (!played || !once) element!.dataset.reveal = "waiting";
				},
				{threshold: 0, rootMargin: "0px 0px -2% 0px"}
			);
			observer.observe(element!);
		}
		function handleVisibility() {
			if (document.hidden) {
				observer?.disconnect();
				observer = undefined;
				element!.dataset.inView = "false";
			} else configure();
		}
		// Moving keyboard focus into content always exposes it immediately.
		element.addEventListener("focusin", show);
		media.addEventListener("change", configure);
		document.addEventListener("visibilitychange", handleVisibility);
		configure();
		return () => {
			observer?.disconnect();
			media.removeEventListener("change", configure);
			document.removeEventListener("visibilitychange", handleVisibility);
			element.removeEventListener("focusin", show);
			// `data-reveal` stays: it is the state the server wrote and the next run (React runs an effect twice in development)
			// starts from it. Removing it would paint the element whole for the frame between the two runs.
			delete element.dataset.inView;
		};
	}, [disabled, once, effect, delay, duration]);

	const motionStyle: AtmosphereStyle = {...style, "--a00-reveal-delay": `${Math.max(0, delay)}ms`};
	if (duration !== undefined) motionStyle["--a00-reveal-duration"] = `${Math.max(0, duration)}ms`;
	return createElement(
		as,
		{
			...props,
			ref,
			style: motionStyle,
			"data-effect": effect,
			// Written by the server (see above); the effect takes over the attribute after hydration.
			"data-reveal": disabled ? "shown" : "playing",
			className: cn(
				styles.root,
				as === "span" && styles.inline,
				shimmer && styles.shimmer,
				className
			),
		},
		children
	);
}
