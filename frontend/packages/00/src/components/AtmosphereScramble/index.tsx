"use client";

import {useEffect, useRef, type HTMLAttributes} from "react";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "../../motion-gate";
import {runTextMotion, scrambleText} from "../../text-motion";
import {cn} from "../../utils";
import styles from "./scramble.module.css";

export type AtmosphereScrambleProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** The short string: a path, a name, a label. Plain text, a few words at most. */
	text: string;
	/**
	 * When it decodes: `view` (default) once when it comes into view, `hover` each time a fine pointer enters it, `both` the two.
	 * Nothing runs under reduced motion or under the global pause.
	 */
	trigger?: "view" | "hover" | "both";
	/** Milliseconds for the whole decode. Default 700. */
	duration?: number;
};

/**
 * A short string that decodes (00.md section 20.11): its letters and digits cycle through the characters of the
 * glyph ramp (a digit cycles through digits) and settle from left to right, the spaces and the punctuation stay where they are. The real text is always in the
 * DOM and keeps the width of the box (it goes transparent while the decode runs); the animated copy over it is `aria-hidden`.
 * Use it sparingly, for one short string such as the path of a window or a brand mark, never for a sentence.
 */
export function AtmosphereScramble({text, trigger = "view", duration = 700, className, ...props}: AtmosphereScrambleProps) {
	const rootRef = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		let cancel: (() => void) | null = null;
		let overlay: HTMLSpanElement | null = null;
		let seen = false;
		const end = () => {
			cancel?.();
			cancel = null;
			overlay?.remove();
			overlay = null;
			root.removeAttribute("data-state");
		};
		const run = () => {
			if (cancel || prefersReducedMotion()) return;
			if (isAtmosphereMotionPaused(root)) return;
			overlay = document.createElement("span");
			overlay.setAttribute("aria-hidden", "true");
			overlay.className = styles.anim ?? "";
			root.appendChild(overlay);
			root.dataset.state = "run";
			const shown = overlay;
			cancel = runTextMotion(
				(progress, tick) => scrambleText(text, progress, tick),
				duration,
				value => {
					shown.textContent = value;
				},
				end
			);
		};
		let observer: IntersectionObserver | null = null;
		if ((trigger === "view" || trigger === "both") && typeof IntersectionObserver !== "undefined") {
			observer = new IntersectionObserver(
				entries => {
					if (seen || !entries.some(entry => entry.isIntersecting)) return;
					seen = true;
					observer?.disconnect();
					run();
				},
				{threshold: 0.6}
			);
			observer.observe(root);
		}
		const hover = (event: PointerEvent) => {
			if (event.pointerType !== "touch") run();
		};
		if (trigger === "hover" || trigger === "both") root.addEventListener("pointerenter", hover);
		// Reduced motion or the pause arrives in the middle of a decode: it ends on the final text.
		const unwatch = watchAtmosphereMotion(root, () => {
			if (cancel && (prefersReducedMotion() || isAtmosphereMotionPaused(root))) end();
		});
		return () => {
			observer?.disconnect();
			root.removeEventListener("pointerenter", hover);
			unwatch();
			end();
		};
	}, [text, trigger, duration]);
	return (
		<span {...props} ref={rootRef} data-slot="scramble" className={cn(styles.root, className)}>
			<span className={styles.text}>{text}</span>
		</span>
	);
}
