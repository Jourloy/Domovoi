"use client";

import {useParams} from "next/navigation";
import {InvitePage} from "@/components/onboarding";
import {t} from "@/lib/language";

export default function Page() {
	const {token} = useParams<{token: string}>();
	return (
		<>
			<title>{`${t("Invite")} · Domovoi`}</title>
			<InvitePage token={token} />
		</>
	);
}
