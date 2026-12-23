"use client";

import {useCallback, useSyncExternalStore, type RefObject} from "react";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "./motion-gate";

/**
 * What a piece of an app that moves things for itself (a feed that gets a new row, a chart that grows) may do now (00.md section
 * 20.11): `"off"` when the viewer asks for reduced motion, `"paused"` under the global pause, `"run"` when it may move. The server and the
 * first render of the browser say `"off"` (the static HTML), then the hook switches to what the page says.
 */
export type AtmosphereMotionState = "off" | "paused" | "run";

/**
 * May a piece of an app move now? The same rule the layer itself reads (the pause `data-a00-motion="paused"`, the reduced-motion
 * preference), so an app does not copy it. It re-renders when either changes.
 *
 * ```tsx
 * const motion = useAtmosphereMotion();
 * useEffect(() => { if (motion !== "run") return; const id = setInterval(addRow, 4000); return () => clearInterval(id); }, [motion]);
 * ```
 *
 * `from`: a ref to an element, when the pause is set on a holder (the root of an `AtmosphereTheme`) and not on `<html>`.
 */
export function useAtmosphereMotion(from?: RefObject<Element | null>): AtmosphereMotionState {
	// The ref object is stable; its element is read when the subscription is made.
	const subscribe = useCallback((notify: () => void) => watchAtmosphereMotion(from?.current, notify), [from]);
	const read = useCallback((): AtmosphereMotionState => {
		if (prefersReducedMotion()) return "off";
		return isAtmosphereMotionPaused(from?.current) ? "paused" : "run";
	}, [from]);
	return useSyncExternalStore(subscribe, read, () => "off");
}
