"use client";

import {PlusIcon, UsersIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {picked, sheet} from "@/components/cast/figures";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type Model, type TeamRole} from "@/lib/api";
import {ago, count, formatDateTime} from "@/lib/format";
import {draftTitle} from "@/lib/issues";
import {t} from "@/lib/language";
import {modelList, modelPage, modelStageNames, modelStageOrder} from "@/lib/models";
import {roleName, teamOf, type ModelKind} from "@/lib/roles";
import {AcceptWaiting} from "./accept-waiting";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar, WaitingIcon} from "./icons";
import {ProjectMark} from "./label";
import {ModelAcceptance} from "./model-acceptance";
import {PageHeader} from "./page-header";
import {OrderFields, orderInput, orderOf, orderTrouble} from "./performer";
import {SkillIcon} from "./skill-icon";
import {teamLink} from "./stage";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";
import issues from "./issues.module.css";
import styles from "./videos.module.css";

export function ModelsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [models, setModels] = useState<Model[] | null>(null);
	const [roles, loadRoles] = useRoles();
	const [failed, setFailed] = useState(false);
	const [creating, setCreating] = useState<ModelKind | null>(null);

	const load = useCallback(async () => {
		try {
			setModels((await api.models(ws.slug, projectId)).models);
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
				title={t("3D models and animations")}
				description={t("Create a model, order a set of assets from a shared reference, or describe how a finished model should move.")}
				actions={
					team ? (
						<>
							<TeamButton projectId={projectId} />
							<Button variant="outline" onClick={() => setCreating("animation")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New animation")}
							</Button>
							<Button variant="outline" onClick={() => setCreating("set")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Asset set")}
							</Button>
							<Button onClick={() => setCreating("model")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New model")}
							</Button>
						</>
					) : undefined
				}
			/>
			{!models || !team ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("Could not load the models")}</EmptyTitle>
							<EmptyDescription>{t("The service did not respond. Your models are unchanged.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>{t("Try again")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading models")}>
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : (
				<section className={issues.view} aria-label={t("3D models and animations")}>
					<ModelAcceptance team={team} projectId={projectId} onSaved={loadRoles} />
					<AcceptWaiting models={models} team={team} />
					{models.length === 0 ? (
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{t("No models or animations yet")}</EmptyTitle>
								<EmptyDescription>{t("Choose “New model”, “Asset set”, or “New animation” and describe what you need.")}</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ModelList models={models} />
					)}
				</section>
			)}
			{creating && team ? (
				<NewModelDialog kind={creating} team={team} projectId={projectId} onClose={() => setCreating(null)} />
			) : null}
		</>
	);
}

/** Whom the work of the section goes to is set for the whole project. */
export function TeamButton({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	return ws.isOwner ? (
		<Button variant="outline" nativeButton={false} render={<Link href={teamLink(ws.slug, projectId)} />}>
			<UsersIcon aria-hidden="true" strokeWidth={1.5} />
			{t("Set up the team")}
		</Button>
	) : null;
}

export function ModelList({models}: {models: Model[]}) {
	const ws = useWorkspace();
	const items = modelList(models, ws.viewer.id);
	const animations = items.filter(({model}) => model.isAnimation).length;
	const sets = items.filter(({model}) => model.isSet).length;
	const references = items.filter(({model}) => model.isReference).length;
	const stageNames = references ? {...modelStageNames, references: t("In progress"), saved: t("Ready")} : modelStageNames;
	const groups = [
		{key: "waiting", name: t("Waiting for you"), items: items.filter(({waits}) => waits)},
		...modelStageOrder.map(stage => ({
			key: stage,
			name: stageNames[stage],
			items: items.filter(item => item.model.stage === stage && !item.waits),
		})),
	].filter(group => group.items.length > 0);
	return (
		<>
			<p className={issues.summary} role="status">
				{[
					items.length > animations + sets + references && count(items.length - animations - sets - references, ["model", "models"]),
					sets > 0 && count(sets, ["set", "sets"]),
					animations > 0 && count(animations, ["animation", "animations"]),
					references > 0 && count(references, ["reference", "references"]),
				].filter(Boolean).join(" · ")}
			</p>
			<div className={issues.list}>
				{groups.map(group => (
					<section
						key={group.key}
						{...sheet}
						className={issues.group}
						aria-labelledby={`models-${group.key}`}
					>
						<div {...picked(group.key === "waiting")} className={`${issues.groupHeader} ${styles.groupHeader}`}>
							{group.key === "waiting" ? <WaitingIcon /> : null}
							<h2 id={`models-${group.key}`} className={`${styles.groupName} ${issues.groupName}`}>
								{group.name}
							</h2>
							<span className={issues.groupCount}>{group.items.length}</span>
						</div>
						<ul className={issues.rows}>
							{group.items.map(({model, waitingAssets}) => (
								<li key={model.id} className={styles.row}>
									<span className={issues.identifier}>{model.identifier}</span>
									<Link href={`/w/${ws.slug}/${modelPage(model)}/${model.identifier}`} className={issues.title}>
										{model.isSet ? t("Set · ") : null}{model.title}
									</Link>
									<span className={styles.rowMeta}>
										{model.isAnimation ? <span className={styles.rowStage}>{t("Animation")}</span> : null}
										{group.key === "waiting" ? (
											<span className={styles.rowStage}>
												{waitingAssets ? count(waitingAssets, ["asset", "assets"]) : modelStageNames[model.stage]}
											</span>
										) : null}
										<span className={issues.project}>
											<ProjectMark id={model.project.id} /> {model.project.name}
										</span>
										<time dateTime={model.stageAt} title={formatDateTime(model.stageAt)} className={issues.due}>
											{ago(model.stageAt)}
										</time>
										{model.role ? <span className={styles.rowRole}><SkillIcon skill={model.role.skill} size={16} /> {roleName(model.role)}</span> : null}
										<UserAvatar user={model.assignee ?? (model.stage === "saved" || model.stage === "assets" ? model.creator : null)} size="sm" />
									</span>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		</>
	);
}

export function NewModelDialog({
	kind,
	team,
	projectId,
	onClose,
}: {
	kind: ModelKind;
	team: TeamRole[];
	projectId: string;
	onClose: () => void;
}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const isAnimation = kind === "animation";
	const isSet = kind === "set";
	const isReference = kind === "reference";
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [order, setOrder] = useState(orderOf);
	const drafts = useDraftFiles({text: description, onTextChange: setDescription, identifier: null});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	/** A draft stays with its author until they start the first stage. */
	const create = async (start: boolean) => {
		let trouble = drafts.trouble;
		// Whoever draws a reference gives it a title, so one field is enough.
		const name = isReference ? draftTitle(description) : title.trim();
		if (!name) trouble = isReference ? t("Describe what to draw.") : t("Enter a title.");
		else if (start && !description.trim()) {
			trouble = isAnimation ? t("Describe which model to find and how it should move.") : isSet ? t("Describe the idea of the set.") : t("Describe the model you need.");
		} else if (start) trouble ??= orderTrouble(kind, team, order);
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			// A draft keeps what was chosen, but a list of assets with a mistake in it is no reason not to save the text.
			const {performerId, ...assets} = orderInput(kind, team, order);
			const {model} = await api.createModel(ws.slug, {
				projectId, title: name, description: drafts.finalText(), isAnimation, isSet, isReference,
				...(performerId && {performerId}),
				...(orderTrouble(kind, team, {...order, performerId: performerId ?? ws.viewer.id}) ? null : assets),
			});
			if (start) {
				await api.submitModel(ws.slug, model.identifier).catch(() => {
					toast.add({title: t("The description is saved, but could not be handed to an agent. Try again from the issue page."), type: "error"});
				});
			}
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/${modelPage(model)}/${model.identifier}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not create the issue. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<form
					className={app.createForm}
					noValidate
					onPaste={drafts.onPaste}
					onSubmit={(event: FormEvent) => {
						event.preventDefault();
						void create(true);
					}}
				>
					<DialogHeader>
						<DialogTitle>{isSet ? t("New 3D asset set") : isReference ? t("New reference") : isAnimation ? t("New 3D animation") : t("New 3D model")}</DialogTitle>
						<DialogDescription>
							{isAnimation
								? t("Say which model of the project should move and how. Agents find it, and you confirm that it is the right one.")
								: isSet ? t("Describe what the objects have in common. Each one becomes a model of its own in the same style.")
								: isReference ? t("Once you accept the pictures, you can keep the reference as it is or turn it into an issue, a 3D model, an asset set, or an animation.")
								: t("A few sentences are enough. The team does the rest and comes to you with what has to be decided.")}
						</DialogDescription>
					</DialogHeader>
					{isReference ? null : (
						<Field>
							<FieldLabel htmlFor={`${id}-title`}>{t("Title")}</FieldLabel>
							<Input id={`${id}-title`} value={title} maxLength={255} autoFocus onChange={event => setTitle(event.target.value)} />
						</Field>
					)}
					<Field>
						<FieldLabel htmlFor={`${id}-description`}>{isSet ? t("Idea of the set") : isAnimation ? t("Model and motion") : isReference ? t("What to draw") : t("Description")}</FieldLabel>
						<Textarea
							ref={drafts.field}
							id={`${id}-description`}
							className={drafts.dropping ? draft.dropping : undefined}
							value={description}
							rows={8}
							autoFocus={isReference}
							placeholder={isAnimation
								? t("For example, the fox cub from the main menu sits down and wags its tail. The motion lasts two seconds and loops.")
								: isSet ? t("For example, kitchenware for an old lighthouse. Simple shapes, worn copper, and blue enamel. You can attach pictures.")
								: isReference ? t("What to draw, in what style, and what for. You can paste or drag in example pictures.")
								: t("What it is, its style and size, and what should move. You can paste or drag in example pictures.")}
							onChange={event => setDescription(event.target.value)}
						/>
						<DraftFiles drafts={drafts} />
					</Field>
					<OrderFields kind={kind} team={team} projectId={projectId} value={order} disabled={busy} onChange={setOrder} />
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy || drafts.uploading} onClick={() => void create(false)}>
							{t("Save description")}
						</Button>
						<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
							{drafts.uploading ? t("Uploading files") : t("Start work")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
