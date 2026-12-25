"use client";

import {useParams} from "next/navigation";
import type {ReactNode} from "react";
import {AppShell} from "@/components/shell";
import {Workspace} from "@/components/workspace";

export default function WorkspaceLayout({children}: {children: ReactNode}) {
	const {slug} = useParams<{slug: string}>();
	return (
		<Workspace key={slug} slug={slug}>
			<AppShell>{children}</AppShell>
		</Workspace>
	);
}
