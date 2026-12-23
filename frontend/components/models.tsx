"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {PlusIcon, SlidersHorizontalIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Model, type ModelWorkflow} from "@/lib/api";
import {ago, count, formatDateTime} from "@/lib/format";
import {modelList, modelPage, modelStageNames, modelStageOrder} from "@/lib/models";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar, WaitingIcon} from "./icons";
import {ProjectMark} from "./label";
import {ModelWorkflowDialog} from "./model-workflow";
import {PageHeader} from "./page-header";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";
import issues from "./issues.module.css";
import styles from "./videos.module.css";
import waiting from "./waiting.module.css";

type OrderKind = "model" | "animation" | "set" | "reference";

export function ModelsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const [state, setState] = useState<{models: Model[]; workflow: ModelWorkflow | null} | null>(null);
	const [failed, setFailed] = useState(false);
	const [editing, setEditing] = useState(false);
	const [creating, setCreating] = useState<OrderKind | null>(null);
	const [accepting, setAccepting] = useState(false);

	const load = useCallback(async () => {
		try {
			const [{models}, {workflows}] = await Promise.all([api.models(ws.slug, projectId), api.modelWorkflows(ws.slug)]);
			setState({models, workflow: workflows.find(item => item.projectId === projectId) ?? null});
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

	const {models, workflow} = state ?? {models: [], workflow: null};
	const reviewing = models.filter(model => model.stage === "model_review").length;
	const acceptWaiting = async () => {
		setAccepting(true);
		try {
			const {accepted, waiting} = await api.acceptWaitingModels(ws.slug, projectId);
			const models = ["model", "models"] as [string, string];
			toast.add({
				title: accepted === waiting
					? `${count(accepted, models)} accepted`
					: `Accepted ${accepted} of ${waiting}. The rest are below the threshold or not evaluated and wait for your review.`,
			});
			announceIssuesChanged();
			await load();
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not accept the models. Try again."), type: "error"});
		} finally {
			setAccepting(false);
		}
	};
	const setup = ws.isHuman ? (
		<Button variant={workflow ? "outline" : "default"} onClick={() => setEditing(true)}>
			<SlidersHorizontalIcon aria-hidden="true" strokeWidth={1.5} />
			Set up stages
		</Button>
	) : null;

	return (
		<>
			<PageHeader
				title="3D models and animations"
				description="Create a model, order a set of assets from a shared reference, or describe how a finished model should move."
				actions={
					workflow ? (
						<>
							{setup}
							<Button variant="outline" onClick={() => setCreating("animation")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								New animation
							</Button>
							<Button variant="outline" onClick={() => setCreating("set")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								Asset set
							</Button>
							<Button onClick={() => setCreating("model")}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								New model
							</Button>
						</>
					) : models.length ? setup : undefined
				}
			/>
			{state === null ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>Could not load the models</EmptyTitle>
							<EmptyDescription>The service did not respond. Your models are unchanged.</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>Try again</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label="Loading models">
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : !workflow && !models.length ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>The stages of 3D models are not set up yet</EmptyTitle>
						<EmptyDescription>
							Choose who draws references and who creates models and animations in Blender.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>{setup}</EmptyContent>
				</Empty>
			) : (
				<section className={issues.view} aria-label="3D models and animations">
					{ws.isHuman && workflow?.autoAccept && reviewing > 0 ? (
						<div className={styles.acceptWaiting}>
							<p>
								{count(reviewing, ["model", "models"])} waiting for review. You can accept them by the auto-accept
								rule from the stage settings.
							</p>
							<Button variant="outline" disabled={accepting} aria-busy={accepting || undefined} onClick={() => void acceptWaiting()}>
								Accept by rule
							</Button>
						</div>
					) : null}
					{models.length === 0 ? (
						<Empty>
							<EmptyHeader>
								<EmptyTitle>No models or animations yet</EmptyTitle>
								<EmptyDescription>Choose “New model”, “Asset set”, or “New animation” and describe what you need.</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ModelList models={models} />
					)}
				</section>
			)}
			{editing ? (
				<ModelWorkflowDialog
					projectId={projectId}
					workflow={workflow}
					onClose={() => setEditing(false)}
					onSaved={saved => {
						setState(current => current && {...current, workflow: saved});
						setEditing(false);
					}}
				/>
			) : null}
			{creating ? (
				<NewModelDialog kind={creating} projectId={projectId} onClose={() => setCreating(null)} />
			) : null}
		</>
	);
}

export function ModelList({models}: {models: Model[]}) {
	const ws = useWorkspace();
	const items = modelList(models, ws.viewer.id);
	const animations = items.filter(({model}) => model.isAnimation).length;
	const sets = items.filter(({model}) => model.isSet).length;
	const references = items.filter(({model}) => model.isReference).length;
	const stageNames = references ? {...modelStageNames, references: "In progress", saved: "Ready"} : modelStageNames;
	const groups = [
		{key: "waiting", name: "Waiting for you", items: items.filter(({waits}) => waits)},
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
						className={`${issues.group} ${group.key === "waiting" ? waiting.waiting : ""}`}
						aria-labelledby={`models-${group.key}`}
					>
						<div className={`${issues.groupHeader} ${styles.groupHeader}`}>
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
										{model.isSet ? "Set · " : null}{model.title}
									</Link>
									<span className={styles.rowMeta}>
										{model.isAnimation ? <span className={styles.rowStage}>Animation</span> : null}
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
	projectId,
	onClose,
}: {
	kind: OrderKind;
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
	const drafts = useDraftFiles({text: description, onTextChange: setDescription, identifier: null});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	/** A draft stays with its author until they start the first stage. */
	const create = async (start: boolean) => {
		let trouble = drafts.trouble;
		if (!title.trim()) trouble = "Enter a title.";
		else if (start && !description.trim()) {
			trouble = isAnimation ? "Describe which model to find and how it should move." : isSet ? "Describe the idea of the set." : isReference ? "Describe what to draw." : "Describe the model you need.";
		}
		setError(trouble);
		if (trouble || drafts.uploading) return;
		setBusy(true);
		try {
			const {model} = await api.createModel(ws.slug, {projectId, title: title.trim(), description: drafts.finalText(), isAnimation, isSet, isReference});
			if (start) {
				await api.submitModel(ws.slug, model.identifier).catch(() => {
					toast.add({title: "The description is saved, but could not be handed to an agent. Try again from the issue page.", type: "error"});
				});
			}
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/${modelPage(model)}/${model.identifier}`);
		} catch (cause) {
			setError(errorText(cause, "Could not create the issue. Try again."));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel="Close">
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
						<DialogTitle>{isSet ? "New 3D asset set" : isReference ? "New reference" : isAnimation ? "New 3D animation" : "New 3D model"}</DialogTitle>
						<DialogDescription>
							{isAnimation
								? "An agent will find the model in the project and show a snapshot. Once you confirm it, the agent will draw key poses. Work on the animation starts after you accept those references."
								: isSet ? "An agent will draw a shared reference. Then you will choose the number of assets and can list the ones you need. The agent will come up with the rest."
								: isReference ? "An agent will draw references from the description. Once you accept them, you can keep the reference as it is or turn it into an issue, a 3D model, an asset set, or an animation."
								: "An agent will draw references and a model sheet from the description. Building starts once you accept them."}
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
						<Input id={`${id}-title`} value={title} maxLength={255} autoFocus onChange={event => setTitle(event.target.value)} />
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-description`}>{isSet ? "Idea of the set" : isAnimation ? "Model and motion" : "Description"}</FieldLabel>
						<Textarea
							ref={drafts.field}
							id={`${id}-description`}
							className={drafts.dropping ? draft.dropping : undefined}
							value={description}
							rows={8}
							placeholder={isAnimation
								? "For example, the fox cub from the main menu sits down and wags its tail. The motion lasts two seconds and loops."
								: isSet ? "For example, kitchenware for an old lighthouse. Simple shapes, worn copper, and blue enamel. You can attach pictures."
								: isReference ? "What to draw, in what style, and what for. You can paste or drag in example pictures."
								: "What it is, its style and size, and what should move. You can paste or drag in example pictures."}
							onChange={event => setDescription(event.target.value)}
						/>
						<DraftFiles drafts={drafts} />
					</Field>
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy || drafts.uploading} onClick={() => void create(false)}>
							Save description
						</Button>
						<Button type="submit" disabled={busy || drafts.uploading} aria-busy={busy || undefined}>
							{drafts.uploading ? "Uploading files" : isAnimation ? "Find the model" : "Request references"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
