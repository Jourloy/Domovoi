"use client";

import {ProjectSection} from "@/components/project-section";
import {ShipmentsPage} from "@/components/shipments";

export default function Page() {
	return <ProjectSection title="Releases" page={ShipmentsPage} />;
}
