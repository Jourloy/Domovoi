"use client";

import {useParams} from "next/navigation";
import {ConversationPage} from "@/components/conversations";

export default function Page() {
	const {id} = useParams<{id: string}>();
	return (
		<>
			<title>Conversation · Domovoi</title>
			<ConversationPage key={id} id={id} />
		</>
	);
}
