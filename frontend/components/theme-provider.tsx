"use client";

import {ThemeProvider as Provider} from "next-themes";
import type {ReactNode} from "react";
import {usePathname} from "@/components/navigation";

/** The landing page is light for now. The theme chosen for the tracker is kept and applies on every other page. */
export function ThemeProvider({children}: {children: ReactNode}) {
	const landing = usePathname() === "/";
	return (
		<Provider attribute="data-a00-theme" storageKey="domovoi-theme" defaultTheme="system" forcedTheme={landing ? "light" : undefined}>
			{children}
		</Provider>
	);
}
