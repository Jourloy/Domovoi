"use client";

import {ArticlesPage} from "@/components/articles";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Articles")} page={ArticlesPage} />;
}
