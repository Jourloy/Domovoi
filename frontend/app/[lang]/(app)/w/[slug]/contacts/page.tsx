"use client";

import {ContactsPage} from "@/components/contacts";
import {ProjectSection} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	return <ProjectSection title={t("Contacts")} page={ContactsPage} />;
}
