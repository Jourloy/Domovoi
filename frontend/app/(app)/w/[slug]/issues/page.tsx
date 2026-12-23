"use client";

import {IssuesView} from "@/components/issues-view";
import {PageHeader} from "@/components/page-header";
import {useWorkspace} from "@/components/workspace";

const filter = {};

export default function IssuesPage() {
	const ws = useWorkspace();
	return (
		<>
			<title>Issues · Domovoi</title>
			<PageHeader
				title="Issues"
				description={`All issues in “${ws.workspace.name}”. Issue numbers start with ${ws.workspace.key}.`}
			/>
			<IssuesView
				filter={filter}
				everyStatus
				defaults={{}}
				storageKey={`domovoi:issue-filters:all:${ws.slug}`}
				emptyTitle="No issues in this workspace yet"
				emptyText="Create the first one with the button above or the C key."
			/>
		</>
	);
}
