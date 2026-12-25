"use client";

import {ProjectSection} from "@/components/project-section";
import {TestBuildsPage} from "@/components/test-builds";

export default function Page() {
	return <ProjectSection title="Test builds" page={TestBuildsPage} />;
}
