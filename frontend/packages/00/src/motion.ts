/**
 * The global pause of the motion layer (00.md, section 20.11).
 *
 * WCAG 2.2.2: moving content that lasts longer than five seconds must be pausable. The loops of the layer (the flowing glyph
 * field, the marquee, the foil, the blinking caret, the pulse of the status dot) are exactly that, so one switch stops all of
 * them: the attribute `data-a00-motion="paused"` on `<html>` (or on the root of `AtmosphereTheme`). The CSS of every
 * animation reads it (`animation-play-state: paused`, the entrances and the scroll-driven effects show their final state),
 * the loops written in JS stop their timers, and a pointer effect lets go. Without the attribute (or with any other value)
 * the layer moves (unless the viewer asks for reduced motion).
 *
 * This file has no "use client": a Server Component renders the attribute, a client island calls `setAtmosphereMotionPaused`.
 */

/** The attribute of the global pause. */
export const ATMOSPHERE_MOTION_ATTRIBUTE = "data-a00-motion";
/** The value that stops the layer. */
export const ATMOSPHERE_MOTION_PAUSED = "paused";

/**
 * The value of `data-a00-motion` for a paused or a running layer: `"paused"` or `undefined` (the attribute is not rendered).
 *
 * ```tsx
 * <html lang="ru" data-a00-motion={atmosphereMotionAttribute(paused)}>
 * ```
 */
export function atmosphereMotionAttribute(paused: boolean | null | undefined): "paused" | undefined {
	return paused ? ATMOSPHERE_MOTION_PAUSED : undefined;
}

/** Is the layer paused at (or above) this element? Without an element, on `<html>`. A server without a document says no. */
export function isAtmosphereMotionPaused(from?: Element | null): boolean {
	if (typeof document === "undefined") return false;
	const start = from ?? document.documentElement;
	return start.closest(`[${ATMOSPHERE_MOTION_ATTRIBUTE}="${ATMOSPHERE_MOTION_PAUSED}"]`) !== null;
}

/**
 * Pauses or resumes the whole layer: sets or removes `data-a00-motion="paused"` on `root` (default `<html>`). Returns the new
 * state. A product keeps the choice itself (a pause switch of its page); the package keeps nothing.
 */
export function setAtmosphereMotionPaused(paused: boolean, root?: Element | null): boolean {
	if (typeof document === "undefined") return false;
	const target = root ?? document.documentElement;
	if (paused) target.setAttribute(ATMOSPHERE_MOTION_ATTRIBUTE, ATMOSPHERE_MOTION_PAUSED);
	else target.removeAttribute(ATMOSPHERE_MOTION_ATTRIBUTE);
	return paused;
}
