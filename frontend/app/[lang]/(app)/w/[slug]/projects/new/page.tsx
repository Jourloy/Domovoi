"use client";

import {useSearchParams} from "next/navigation";
import {FromAnalysis} from "@/components/analyses";
import {ProjectWizard} from "@/components/project-wizard";
import {useWorkspace} from "@/components/workspace";
import {projectFromIdea} from "@/lib/analyses";
import {t} from "@/lib/language";

export default function Page() {
	const {slug} = useWorkspace();
	const from = useSearchParams().get("analysis");
	return (
		<>
			<title>{`${t("New project")} · Domovoi`}</title>
			{from ? (
				<FromAnalysis key={from} id={from}>
					{data => {
						const initial = projectFromIdea(data, slug);
						return initial && <ProjectWizard initial={initial} />;
					}}
				</FromAnalysis>
			) : (
				<ProjectWizard />
			)}
		</>
	);
}
