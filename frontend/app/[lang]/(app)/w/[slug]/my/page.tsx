"use client";

import {IssuesView} from "@/components/issues-view";
import {PageHeader} from "@/components/page-header";
import {useWorkspace} from "@/components/workspace";
import {t} from "@/lib/language";

const filter = {assignee: ["me"]};

export default function MyIssuesPage() {
	const ws = useWorkspace();
	return (
		<>
			<title>{`${t("My issues")} · Domovoi`}</title>
			<PageHeader title={t("My issues")} description={t("Issues assigned to you in “{name}”.", {name: ws.workspace.name})} />
			<IssuesView
				filter={filter}
				defaults={{assigneeId: ws.viewer.id}}
				hide={["assignee"]}
				storageKey={`domovoi:issue-filters:my:${ws.slug}`}
				emptyTitle={t("Nothing is assigned to you yet")}
				emptyText={t("Issues appear here once they are assigned to you.")}
			/>
		</>
	);
}
