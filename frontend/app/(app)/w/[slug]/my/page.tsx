"use client";

import {IssuesView} from "@/components/issues-view";
import {PageHeader} from "@/components/page-header";
import {useWorkspace} from "@/components/workspace";

const filter = {assignee: ["me"]};

export default function MyIssuesPage() {
	const ws = useWorkspace();
	return (
		<>
			<title>My issues · Domovoi</title>
			<PageHeader title="My issues" description={`Issues assigned to you in “${ws.workspace.name}”.`} />
			<IssuesView
				filter={filter}
				defaults={{assigneeId: ws.viewer.id}}
				hide={["assignee"]}
				storageKey={`domovoi:issue-filters:my:${ws.slug}`}
				emptyTitle="Nothing is assigned to you yet"
				emptyText="Issues appear here once they are assigned to you."
			/>
		</>
	);
}
