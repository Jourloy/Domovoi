"use client";

import {IssuesView} from "@/components/issues-view";
import {PageHeader} from "@/components/page-header";
import {useWorkspace} from "@/components/workspace";
import {t} from "@/lib/language";

const filter = {};

export default function IssuesPage() {
	const ws = useWorkspace();
	return (
		<>
			<title>{`${t("Issues")} · Domovoi`}</title>
			<PageHeader
				title={t("Issues")}
				description={t("All issues in “{name}”. Issue numbers start with {key}.", {name: ws.workspace.name, key: ws.workspace.key})}
			/>
			<IssuesView
				filter={filter}
				everyStatus
				defaults={{}}
				storageKey={`domovoi:issue-filters:all:${ws.slug}`}
				emptyTitle={t("No issues in this workspace yet")}
				emptyText={t("Create the first one with the button above or the C key.")}
			/>
		</>
	);
}
