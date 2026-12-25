"use client";

import {ArchivePage} from "@/components/archive";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Archive")} · Domovoi`}</title>
			<ArchivePage />
		</>
	);
}
