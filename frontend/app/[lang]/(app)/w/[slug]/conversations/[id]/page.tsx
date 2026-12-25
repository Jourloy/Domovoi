"use client";

import {useParams} from "next/navigation";
import {ConversationPage} from "@/components/conversations";
import {t} from "@/lib/language";

export default function Page() {
	const {id} = useParams<{id: string}>();
	return (
		<>
			<title>{`${t("Conversation")} · Domovoi`}</title>
			<ConversationPage key={id} id={id} />
		</>
	);
}
