"use client";

import {WorkspaceRunsPage} from "@/components/workspace-runs";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Statistics")} · Domovoi`}</title>
			<WorkspaceRunsPage />
		</>
	);
}
