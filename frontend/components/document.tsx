"use client";

import type {ReactNode} from "react";
import {usePathname} from "@/components/navigation";
import type {Language} from "@/lib/language/list";

export function Document({language, children}: {language: Language; children: ReactNode}) {
	const landing = usePathname() === "/";
	return (
		<html lang={language} data-a00-card-material="paper" data-domovoi-app={landing ? undefined : ""} suppressHydrationWarning>
			{children}
		</html>
	);
}
