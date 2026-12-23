"use client";

import {useEffect} from "react";
import {startAtmosphereMotionRuntime} from "../../motion-runtime";

/**
 * Starts the motion runtime of the document (00.md section 20.11) and renders nothing. `AtmosphereTheme` mounts it, so a page
 * on the theme has it already; mount it yourself only on a page that has no theme. Any number of instances share one runtime,
 * which stops with the last of them.
 *
 * The runtime does the work CSS cannot: it shows panels, cards, windows, numerals and headings once when they come into view,
 * decodes and counts numerals, follows the pointer for the sheen of the foil, the spotlight of an ink panel, the light of a
 * bento cell and the magnetic elements, and pauses the loops that are off screen. It stops under reduced motion, and the parts
 * that move things stop under the global pause (`data-a00-motion="paused"`).
 */
export function AtmosphereMotionRuntime(): null {
	useEffect(() => startAtmosphereMotionRuntime(), []);
	return null;
}
