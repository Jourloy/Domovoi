"use client";

import {ModelsPage} from "@/components/models";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("3D models and animations")} page={ModelsPage} />;
}
