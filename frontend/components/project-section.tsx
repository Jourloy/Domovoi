"use client";

import {redirect, useSearchParams} from "next/navigation";
import type {ComponentType} from "react";
import {showProjectSections} from "@/lib/routes";
import {usePageProject, useWorkspace} from "./workspace";

export function useSectionProject() {
	const ws = useWorkspace();
	const projectId = useSearchParams().get("project");
	const project = ws.projects.find(item => item.id === projectId);
	usePageProject(project?.id);
	if (!project) redirect(`/w/${ws.slug}/projects`);
	if (!showProjectSections(project)) redirect(`/w/${ws.slug}/projects/${project.id}`);
	return project;
}

export function ProjectSection({title, page: Page}: {title: string; page: ComponentType<{projectId: string}>}) {
	const project = useSectionProject();
	return (
		<>
			<title>{`${title} · ${project.name} · Domovoi`}</title>
			<Page key={project.id} projectId={project.id} />
		</>
	);
}
