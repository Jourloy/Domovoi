"use client";

import {DealsPage} from "@/components/deals";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Deals")} page={DealsPage} />;
}
