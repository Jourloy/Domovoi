"use client";

import {RecurrencesPage} from "@/components/recurrences";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Recurring")} · Domovoi`}</title>
			<RecurrencesPage />
		</>
	);
}
