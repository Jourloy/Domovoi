"use client";

import {useParams} from "next/navigation";
import {ContactPage} from "@/components/contacts";
import {useSectionProject} from "@/components/project-section";
import {t} from "@/lib/language";

export default function Page() {
	const {id} = useParams<{id: string}>();
	const project = useSectionProject();
	return (
		<>
			<title>{t("Contact · {name} · Domovoi", {name: project.name})}</title>
			<ContactPage key={`${project.id}:${id}`} id={id} project={project} />
		</>
	);
}
