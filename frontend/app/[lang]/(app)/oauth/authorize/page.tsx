"use client";

import {AuthorizePage} from "@/components/authorize";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Connect an assistant")} · Domovoi`}</title>
			<AuthorizePage />
		</>
	);
}
