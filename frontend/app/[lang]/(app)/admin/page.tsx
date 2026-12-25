"use client";

import {AdminPage} from "@/components/admin";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Admin")} · Domovoi`}</title>
			<AdminPage />
		</>
	);
}
