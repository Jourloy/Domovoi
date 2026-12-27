"use client";

import {useParams} from "next/navigation";
import {Attachments} from "@/components/attachments";
import {DealView} from "@/components/deal-view";

export default function DealPage() {
	const {identifier} = useParams<{identifier: string}>();
	const id = decodeURIComponent(identifier).toUpperCase();
	return (
		<>
			<title>{`${id} · Domovoi`}</title>
			<Attachments key={id} identifier={id}>
				<DealView identifier={id} />
			</Attachments>
		</>
	);
}
