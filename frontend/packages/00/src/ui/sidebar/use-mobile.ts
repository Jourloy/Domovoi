"use client";
import {useSyncExternalStore} from "react";

/**
 * Below this width the sidebar is a sheet. shadcn switches at 768px; 00 switches at 1024px, like `SidebarShell`
 * (docs/design/00.md section 10.4), so a tablet in portrait gets the sheet and the bottom of the page stays free.
 * The same number is written in `sidebar.module.css` (`@media (max-width: 1023px)`).
 */
export const SIDEBAR_MOBILE_BREAKPOINT = 1024;

const query = `(max-width: ${SIDEBAR_MOBILE_BREAKPOINT - 1}px)`;

function subscribe(onChange: () => void) {
	const list = window.matchMedia(query);
	list.addEventListener("change", onChange);
	return () => list.removeEventListener("change", onChange);
}

const getSnapshot = () => window.matchMedia(query).matches;
/** The server renders the desktop markup; the CSS hides it below 1024px, so a phone sees no flash before hydration. */
const getServerSnapshot = () => false;

/** True while the viewport is narrower than 1024px. Reads `matchMedia` after hydration. */
export function useIsMobile() {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
