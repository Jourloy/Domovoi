"use client";

import {PlusIcon, SlidersHorizontalIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {api, type Model, type ReferenceWorkflow} from "@/lib/api";
import {t} from "@/lib/language";
import {useIssuesChanged} from "./create-issue";
import {ModelList, NewModelDialog} from "./models";
import {PageHeader} from "./page-header";
import {ReferenceAgentDialog} from "./reference-agent";
import {useWorkspace} from "./workspace";
import issues from "./issues.module.css";

/** Pictures on their own, whatever they are for; those a model is built by belong to the model. */
export function ReferencesPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [state, setState] = useState<{references: Model[]; workflow: ReferenceWorkflow | null} | null>(null);
	const [failed, setFailed] = useState(false);
	const [editing, setEditing] = useState(false);
	const [creating, setCreating] = useState(false);

	const load = useCallback(async () => {
		try {
			const [{models}, {workflows}] = await Promise.all([api.references(ws.slug, projectId), api.referenceWorkflows(ws.slug)]);
			setState({references: models, workflow: workflows.find(item => item.projectId === projectId) ?? null});
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [ws.slug, projectId]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);
	useEffect(() => {
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	const {references, workflow} = state ?? {references: [], workflow: null};
	const setup = ws.isHuman ? (
		<Button variant={workflow ? "outline" : "default"} onClick={() => setEditing(true)}>
			<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} />
			{t("Set up agent")}
		</Button>
	) : null;

	return (
		<>
			<PageHeader
				title={t("References")}
				description={t("Describe what to draw. You can keep an accepted reference as it is or turn it into an issue, a 3D model, an asset set, or an animation.")}
				actions={
					workflow ? (
						<>
							{setup}
							<Button onClick={() => setCreating(true)}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New reference")}
							</Button>
						</>
					) : references.length ? setup : undefined
				}
			/>
			{state === null ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("Could not load the references")}</EmptyTitle>
							<EmptyDescription>{t("The service did not respond. Your references are unchanged.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>{t("Try again")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading references")}>
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : references.length ? (
				<section className={issues.view} aria-label={t("References")}>
					<ModelList models={references} />
				</section>
			) : (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{workflow ? t("No references yet") : t("No agent chosen for references yet")}</EmptyTitle>
						<EmptyDescription>
							{workflow
								? t("Select “New reference” and describe what to draw.")
								: t("Choose who draws references in this project. You do not need to set up the stages of 3D models for this.")}
						</EmptyDescription>
					</EmptyHeader>
					{workflow ? null : <EmptyContent>{setup}</EmptyContent>}
				</Empty>
			)}
			{editing ? (
				<ReferenceAgentDialog
					projectId={projectId}
					workflow={workflow}
					onClose={() => setEditing(false)}
					onSaved={saved => {
						setState(current => current && {...current, workflow: saved});
						setEditing(false);
					}}
				/>
			) : null}
			{creating ? <NewModelDialog kind="reference" projectId={projectId} onClose={() => setCreating(false)} /> : null}
		</>
	);
}
