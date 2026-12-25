"use client";

import {useParams} from "next/navigation";
import {Attachments} from "@/components/attachments";
import {ModelView} from "@/components/model-view";

export default function ReferencePage() {
	const {identifier} = useParams<{identifier: string}>();
	const id = decodeURIComponent(identifier).toUpperCase();
	return (
		<>
			<title>{`${id} · Domovoi`}</title>
			<Attachments key={id} identifier={id}>
				<ModelView identifier={id} page="reference" />
			</Attachments>
		</>
	);
}
