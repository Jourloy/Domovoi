"use client";

import {VideosPage} from "@/components/videos";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Videos")} page={VideosPage} />;
}
