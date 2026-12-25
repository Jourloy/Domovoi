"use client";

import {ProjectSection} from "@/components/project-section";
import {ReferencesPage} from "@/components/references";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("References")} page={ReferencesPage} />;
}
