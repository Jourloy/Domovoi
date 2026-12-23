"use client";

import {ConversationsPage} from "@/components/conversations";
import {ProjectSection} from "@/components/project-section";

export default function Page() {
	return <ProjectSection title="Conversations" page={ConversationsPage} />;
}
