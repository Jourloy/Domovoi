"use client";

import {ProjectsPage} from "@/components/projects";
import {t} from "@/lib/language";

export default function Page() {
	return (
		<>
			<title>{`${t("Projects")} · Domovoi`}</title>
			<ProjectsPage />
		</>
	);
}
