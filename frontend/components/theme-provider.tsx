"use client";

import {ThemeProvider as Provider} from "next-themes";
import type {ReactNode} from "react";

export function ThemeProvider({children}: {children: ReactNode}) {
	return (
		<Provider attribute="data-a00-theme" storageKey="domovoi-theme" defaultTheme="system">
			{children}
		</Provider>
	);
}
