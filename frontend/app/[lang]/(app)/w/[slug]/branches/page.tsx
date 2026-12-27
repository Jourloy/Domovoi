"use client";

import {BranchesPage} from "@/components/branches";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Branches")} page={BranchesPage} />;
}
