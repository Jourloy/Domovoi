"use client";

import {useParams} from "next/navigation";
import {Attachments} from "@/components/attachments";
import {IssueView} from "@/components/issue-view";

export default function IssuePage() {
	const {identifier} = useParams<{identifier: string}>();
	const id = decodeURIComponent(identifier).toUpperCase();
	return (
		<>
			<title>{`${id} · Domovoi`}</title>
			<Attachments key={id} identifier={id}>
				<IssueView identifier={id} />
			</Attachments>
		</>
	);
}
