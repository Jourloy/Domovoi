"use client";

import {SettingsPage} from "@/components/settings";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Settings")} · Domovoi`}</title>
			<SettingsPage />
		</>
	);
}
