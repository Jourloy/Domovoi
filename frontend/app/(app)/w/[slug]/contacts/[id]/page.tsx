"use client";

import {useParams} from "next/navigation";
import {ContactPage} from "@/components/contacts";
import {useSectionProject} from "@/components/project-section";

export default function Page() {
	const {id} = useParams<{id: string}>();
	const project = useSectionProject();
	return (
		<>
			<title>{`Contact · ${project.name} · Domovoi`}</title>
			<ContactPage key={`${project.id}:${id}`} id={id} project={project} />
		</>
	);
}
