"use client";

import {ProjectSection} from "@/components/project-section";
import {TestBuildsPage} from "@/components/test-builds";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Test builds")} page={TestBuildsPage} />;
}
