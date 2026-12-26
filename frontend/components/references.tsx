"use client";

import {PlusIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Button} from "@/components/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {api, type Model} from "@/lib/api";
import {t} from "@/lib/language";
import {teamOf} from "@/lib/roles";
import {AcceptWaiting} from "./accept-waiting";
import {useIssuesChanged} from "./create-issue";
import {ModelList, NewModelDialog, TeamButton} from "./models";
import {PageHeader} from "./page-header";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import issues from "./issues.module.css";

/** Pictures on their own, whatever they are for; those a model is built by belong to the model. */
export function ReferencesPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [references, setReferences] = useState<Model[] | null>(null);
	const [roles] = useRoles();
	const [failed, setFailed] = useState(false);
	const [creating, setCreating] = useState(false);

	const load = useCallback(async () => {
		try {
			setReferences((await api.references(ws.slug, projectId)).models);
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

	const team = roles ? teamOf(roles.roles, projectId) : null;

	return (
		<>
			<PageHeader
				title={t("References")}
				description={t("Describe what to draw. You can keep an accepted reference as it is or turn it into an issue, a 3D model, an asset set, or an animation.")}
				actions={
					team ? (
						<>
							<TeamButton projectId={projectId} />
							<Button onClick={() => setCreating(true)}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New reference")}
							</Button>
						</>
					) : undefined
				}
			/>
			{!references || !team ? (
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
					<AcceptWaiting models={references} team={team} />
					<ModelList models={references} />
				</section>
			) : (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("No references yet")}</EmptyTitle>
						<EmptyDescription>{t("Select “New reference” and describe what to draw.")}</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
			{creating && team ? <NewModelDialog kind="reference" team={team} projectId={projectId} onClose={() => setCreating(false)} /> : null}
		</>
	);
}
