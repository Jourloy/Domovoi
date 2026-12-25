"use client";

import {ProjectSection} from "@/components/project-section";
import {ShipmentsPage} from "@/components/shipments";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Releases")} page={ShipmentsPage} />;
}
