"use client";

import {useParams} from "next/navigation";
import {InvitePage} from "@/components/onboarding";

export default function Page() {
	const {token} = useParams<{token: string}>();
	return (
		<>
			<title>Invite · Domovoi</title>
			<InvitePage token={token} />
		</>
	);
}
