import {ATMOSPHERE_MOTION_ATTRIBUTE, isAtmosphereMotionPaused} from "./motion";

/**
 * What a piece of the motion layer written in JS asks before it moves (00.md, section 20.11): is the layer paused, does the viewer
 * ask for reduced motion. Browser only; every function says "no" without a document.
 *
 * The layer has no switches: a piece moves unless the viewer asks for reduced motion, and it holds its frame under the pause
 * (`data-a00-motion="paused"` on `<html>` or on the nearest holder above the piece).
 */

/** Does the viewer ask for reduced motion? */
export function prefersReducedMotion(): boolean {
	return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Calls `onChange` when something a piece of the layer reads changes: the pause (`data-a00-motion`) on `<html>` or on the nearest
 * holder, and the reduced-motion preference. Returns the stop function.
 */
export function watchAtmosphereMotion(from: Element | null | undefined, onChange: () => void): () => void {
	if (typeof document === "undefined") return () => {};
	const observer = new MutationObserver(onChange);
	const options = {attributes: true, attributeFilter: [ATMOSPHERE_MOTION_ATTRIBUTE]};
	observer.observe(document.documentElement, options);
	const holder = from?.closest(`[${ATMOSPHERE_MOTION_ATTRIBUTE}]`);
	if (holder && holder !== document.documentElement) observer.observe(holder, options);
	const media = window.matchMedia("(prefers-reduced-motion: reduce)");
	media.addEventListener("change", onChange);
	return () => {
		observer.disconnect();
		media.removeEventListener("change", onChange);
	};
}

export {isAtmosphereMotionPaused};
