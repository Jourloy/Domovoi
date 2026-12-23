"use client";
import {createContext, useContext} from "react";

/**
 * Where the portaled layers of `@jourloy/00/ui` (popover, menu, tooltip, dialog, sheet, toast...) render.
 *
 * - `undefined` — there is no `AtmosphereTheme` above: Base UI portals into `document.body`
 *   and the tokens come from `:root` (or from the fallbacks written in the CSS).
 * - `null` — an `AtmosphereTheme` is mounted, but its root element is not attached yet (the first render):
 *   Base UI waits for the container, so the layer is never drawn outside the theme for one frame.
 * - `HTMLElement` — the root of the nearest `AtmosphereTheme`: the layer is a descendant of the theme root
 *   and inherits every `--a00-*` override set on it (`style`, `className`, `cardMaterial`).
 *
 * The value is exactly what Base UI's `Portal` takes as `container`, so a ui component passes it through
 * unchanged: `<Popover.Portal container={usePortalContainer()}>`.
 */
export type PortalContainer = HTMLElement | null | undefined;

export const PortalContainerContext = createContext<PortalContainer>(undefined);

/** The element portaled ui layers render into (see {@link PortalContainer}). */
export function usePortalContainer(): PortalContainer {
	return useContext(PortalContainerContext);
}
