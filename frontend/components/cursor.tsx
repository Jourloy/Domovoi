"use client";

import {useSyncExternalStore} from "react";
import {AtmosphereCursor} from "@jourloy/00/components/AtmosphereCursor";
import {usePathname} from "./navigation";

const KEY = "domovoi-cursor";
const CHANGED = "domovoi-cursor-changed";

/** Pages with a pause of their own. The setting of the tracker does not reach them. */
const PUBLIC = ["/", "/login"];

function systemCursor(): boolean {
	try {
		return localStorage.getItem(KEY) === "system";
	} catch {
		return false;
	}
}

export function setSystemCursor(system: boolean) {
	try {
		if (system) localStorage.setItem(KEY, "system");
		else localStorage.removeItem(KEY);
	} catch {
		// Private mode: the choice cannot be kept.
	}
	window.dispatchEvent(new Event(CHANGED));
}

function watchSystemCursor(notify: () => void) {
	window.addEventListener(CHANGED, notify);
	window.addEventListener("storage", notify);
	return () => {
		window.removeEventListener(CHANGED, notify);
		window.removeEventListener("storage", notify);
	};
}

/** Has the person asked for the cursor of the system in the tracker? Kept in the browser, like the theme. */
export const useSystemCursor = () => useSyncExternalStore(watchSystemCursor, systemCursor, () => false);

/** The cursor of the site (00.md §20.18). Under the pause and reduced motion the browser shows its own. */
export function Cursor() {
	const system = useSystemCursor();
	const pathname = usePathname();
	return <AtmosphereCursor enabled={!system || PUBLIC.includes(pathname)} />;
}
