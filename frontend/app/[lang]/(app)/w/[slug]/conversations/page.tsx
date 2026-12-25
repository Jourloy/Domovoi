"use client";

import {ConversationsPage} from "@/components/conversations";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Conversations")} page={ConversationsPage} />;
}
