"use client";

import {usePathname} from "next/navigation";
import type {ReactNode} from "react";

export function Document({children}: {children: ReactNode}) {
	const landing = usePathname() === "/";
	return (
		<html lang="en" data-a00-card-material="paper" data-domovoi-app={landing ? undefined : ""} suppressHydrationWarning>
			{children}
		</html>
	);
}
