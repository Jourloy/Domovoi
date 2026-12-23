"use client";

import {PlusIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {AtmosphereIcon, type AtmosphereIconName} from "@jourloy/00/components/AtmosphereIcon";
import {Button} from "@jourloy/00/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {FieldError} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Switch} from "@jourloy/00/ui/switch";
import {api, errorText, type AutoAccept, type Member, type ModelWork, type ModelWorkflow, type StageFile} from "@/lib/api";
import {computerOf, reportOf} from "@/lib/automation";
import {canDraw, modelStageNames, modelWork} from "@/lib/models";
import {useAutomation} from "./automation";
import {AssigneePicker} from "./pickers";
import {StageSetup, useStageUploads} from "./stage";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./videos.module.css";

const hints: Record<ModelWork, string> = {
	references: "For example: game style, palette, where to find finished models as examples",
	planning: "For example: always split off the head and hands, give textures to Codex",
	modeling: "For example: triangle limit, export format, folder for models",
	model_check: "For example: check ears and nostrils up close, do not let texture seams through",
};
const icons: Record<ModelWork, AtmosphereIconName> = {
	references: "layers",
	planning: "account-group",
	modeling: "commands",
	model_check: "review",
};
/** Stages a project can do without: their names here, what is said when nobody is chosen, and what the stage gives. */
const optional: Partial<Record<ModelWork, {name: string; none: string; about: string}>> = {
	planning: {
		name: "Orchestrator",
		none: "No orchestrator",
		about: "Splits the model or your changes into sub-issues and hands them to workers. The agent of the “Modeling” stage puts the model together.",
	},
	model_check: {
		name: "Evaluator",
		none: "No evaluator",
		about: "A separate agent checks each criterion. If any score is 8 out of 10 or lower, the model is sent back for changes. After two returns the decision is yours.",
	},
};
/** The same limit is in the API. */
const maxWorkers = 6;
const isAgent = (member: Member) => member.kind === "app";
const canDo: Record<ModelWork, (member: Member) => boolean> = {
	references: canDraw,
	planning: isAgent,
	modeling: isAgent,
	model_check: isAgent,
};

const autoRules: {value: AutoAccept["rule"]; label: string}[] = [
	{value: "average", label: "If the evaluator's average score is at least"},
	{value: "minimum", label: "If every evaluator score is at least"},
	{value: "always", label: "Always"},
];

type StageDraft = {stage: ModelWork; assigneeId: string | null; model: string; instructions: string; files: StageFile[]};

type WorkerDraft = {key: string; assigneeId: string; model: string};

/** What an agent runs on here: the models its program on the computer offers, or the one it is set to. */
export function ModelSelect({
	models,
	name,
	value,
	onChange,
}: {
	models: string[];
	name: string;
	value: string;
	onChange: (model: string) => void;
}) {
	// What is chosen stays in the list even if the computer does not offer it any more.
	const options = value && !models.includes(value) ? [value, ...models] : models;
	if (!options.length) return null;
	return (
		<NativeSelect aria-label={`${name}, AI model`} value={value} onChange={event => onChange(event.target.value)}>
			<NativeSelectOption value="">AI model from settings</NativeSelectOption>
			{options.map(model => (
				<NativeSelectOption key={model} value={model}>
					{model}
				</NativeSelectOption>
			))}
		</NativeSelect>
	);
}

export function ModelWorkflowDialog({
	projectId,
	workflow,
	onClose,
	onSaved,
}: {
	projectId: string;
	workflow: ModelWorkflow | null;
	onClose: () => void;
	onSaved: (workflow: ModelWorkflow) => void;
}) {
	const ws = useWorkspace();
	const [stages, setStages] = useState<StageDraft[]>(() =>
		modelWork.map(stage => {
			const saved = workflow?.stages.find(item => item.stage === stage);
			return {
				stage,
				assigneeId: (saved ? saved.assignee?.id : optional[stage] ? null : ws.members.find(canDo[stage])?.id) ?? null,
				model: saved?.model ?? "",
				instructions: saved?.instructions ?? "",
				files: saved?.files ?? [],
			};
		})
	);
	const [workers, setWorkers] = useState<WorkerDraft[]>(() =>
		(workflow?.workers ?? []).map(({number, assignee, model}) => ({key: String(number), assigneeId: assignee.id, model}))
	);
	const [autoOn, setAutoOn] = useState(Boolean(workflow?.autoAccept));
	const [autoRule, setAutoRule] = useState<AutoAccept["rule"]>(workflow?.autoAccept?.rule ?? "always");
	const [thresholdText, setThresholdText] = useState(workflow?.autoAccept?.threshold?.toString().replace(".", ",") ?? "9");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const id = useId();
	const checks = Boolean(stages.find(item => item.stage === "model_check")?.assigneeId);
	const scored = autoRule !== "always";
	const threshold = Math.round(Number(thresholdText.trim().replace(",", ".")) * 10) / 10;
	const thresholdOk = !scored || (thresholdText.trim() !== "" && threshold > 0 && threshold <= 10);
	const autoOk = !autoOn || !scored || (checks && thresholdOk);

	const [automation] = useAutomation();
	const modelsOf = (agentId: string) => reportOf(automation && computerOf(automation, projectId), agentId)?.models ?? [];
	const agents = ws.members.filter(isAgent);
	const addWorker = () =>
		setWorkers(current => [
			...current,
			{key: crypto.randomUUID(), assigneeId: agents[current.length % agents.length].id, model: ""},
		]);
	const removeWorker = (key: string) => setWorkers(current => current.filter(item => item.key !== key));
	const changeWorker = (key: string, part: Partial<WorkerDraft>) =>
		setWorkers(current => current.map(item => (item.key === key ? {...item, ...part} : item)));
	const change = (stage: ModelWork, part: (current: StageDraft) => Partial<StageDraft>) =>
		setStages(current => current.map(item => (item.stage === stage ? {...item, ...part(item)} : item)));
	const {uploads, attach} = useStageUploads<ModelWork>(projectId, (stage, file) =>
		change(stage, current => ({files: [...current.files, file]}))
	);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const input = {
				stages: stages.map(item => ({...item, files: item.files.map(file => file.id)})),
				workers: workers.map(({assigneeId, model}) => ({assigneeId, model})),
				autoAccept: autoOn ? {rule: autoRule, threshold: scored ? threshold : null} : null,
			};
			onSaved((await api.saveModelWorkflow(ws.slug, projectId, input)).workflow);
		} catch (cause) {
			setError(errorText(cause, "Could not save the stages. Try again."));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel="Close" className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>3D model stages</DialogTitle>
						<DialogDescription>
							You review the references and the finished work. For an animation, the agent of the “Modeling” stage first shows
							a picture of the model from the project. Once you confirm the choice, the agent of the “References” stage draws the
							key poses. For an asset set, the reference author completes the list, and the modeler builds each model in its own session.
						</DialogDescription>
					</DialogHeader>
					<ul className={styles.stageList} aria-label="Stages">
						{stages.map(({stage, assigneeId, model, instructions, files}) => {
							const name = optional[stage]?.name ?? modelStageNames[stage];
							const able = ws.members.filter(canDo[stage]);
							return (
								<li key={stage} className={styles.stageRow}>
									<div className={styles.stageHead}>
										<AtmosphereIcon name={icons[stage]} size={16} motion="never" />
										<span className={styles.stageName}>{name}</span>
										<AssigneePicker
											members={able}
											value={assigneeId ? (ws.member(assigneeId) ?? null) : null}
											onChange={next => {
												change(stage, () => ({assigneeId: next, model: ""}));
												if (stage === "planning" && next && !workers.length) addWorker();
											}}
											layout="chip"
											title={`${name}, agent`}
											none={optional[stage]?.none ?? "No agent selected"}
										/>
										{assigneeId ? (
											<ModelSelect
												models={modelsOf(assigneeId)}
												name={name}
												value={model}
												onChange={next => change(stage, () => ({model: next}))}
											/>
										) : null}
									</div>
									{optional[stage] ? (
										<p className={app.muted}>
											{stage === "model_check" && autoOn && scored
												? "A separate agent checks each criterion. The evaluator accepts the model or sends it back based on the auto-accept threshold below."
												: optional[stage].about}
										</p>
									) : null}
									{stage === "model_check" && automation?.criteria ? (
										<p>{automation.criteria.model.map(item => item.name).join(" · ")}</p>
									) : null}
									{stage === "planning" && assigneeId ? (
										<div className={styles.workers}>
											<span className={styles.stageName}>Sub-issue workers</span>
											<ul className={styles.files} aria-label="Sub-issue workers">
												{workers.map((worker, index) => (
													<li key={worker.key} className={styles.worker}>
														<AssigneePicker
															members={agents}
															value={ws.member(worker.assigneeId) ?? null}
															onChange={next =>
																next ? changeWorker(worker.key, {assigneeId: next, model: ""}) : removeWorker(worker.key)
															}
															layout="chip"
															title={`Worker ${index + 1}`}
															none="Remove worker"
														/>
														<ModelSelect
															models={modelsOf(worker.assigneeId)}
															name={`Worker ${index + 1}`}
															value={worker.model}
															onChange={next => changeWorker(worker.key, {model: next})}
														/>
													</li>
												))}
											</ul>
											{workers.length < maxWorkers ? (
												<Button type="button" variant="outline" size="sm" onClick={addWorker}>
													<PlusIcon aria-hidden="true" strokeWidth={1.5} />
													Add worker
												</Button>
											) : null}
											<p className={app.muted}>
												You can add the same agent more than once. The number working at the same time is limited in the agent
												settings.
											</p>
										</div>
									) : null}
									{able.length ? null : (
										<p className={app.muted}>
											{stage === "references"
												? "Only Codex and Antigravity (Gemini) can draw. Connect one of them in the settings."
												: "The workspace has no agents. Connect them in the settings."}
										</p>
									)}
									<StageSetup
										name={name}
										hint={hints[stage]}
										instructions={instructions}
										files={files}
										uploads={uploads.filter(item => item.stage === stage)}
										onChange={part => change(stage, () => part)}
										onAttach={list => list.forEach(file => void attach(stage, file))}
									/>
								</li>
							);
						})}
					</ul>
					<div className={styles.autoAccept}>
						<div className={styles.stageHead}>
							<Switch
								id={`${id}-auto`}
								size="sm"
								checked={autoOn}
								onCheckedChange={on => {
									setAutoOn(on);
									if (on && !workflow?.autoAccept) setAutoRule(checks ? "average" : "always");
								}}
							/>
							<label htmlFor={`${id}-auto`} className={styles.stageName}>
								Accept finished models without me
							</label>
						</div>
						{autoOn ? (
							<>
								<div className={styles.autoBar}>
									<NativeSelect
										aria-label="When to accept"
										value={autoRule}
										onChange={event => setAutoRule(event.target.value as AutoAccept["rule"])}
									>
										{autoRules.map(rule => (
											<NativeSelectOption key={rule.value} value={rule.value}>
												{rule.label}
											</NativeSelectOption>
										))}
									</NativeSelect>
									{scored ? (
										<Input
											className={styles.threshold}
											aria-label="Threshold"
											inputMode="decimal"
											value={thresholdText}
											aria-invalid={!thresholdOk || undefined}
											onChange={event => setThresholdText(event.target.value)}
										/>
									) : null}
								</div>
								{!thresholdOk ? (
									<FieldError>Enter a threshold from 0.1 to 10.</FieldError>
								) : scored && !checks ? (
									<FieldError>The threshold is compared with the evaluator's scores. Choose an evaluator or always accept.</FieldError>
								) : (
									<p className={app.muted}>
										{scored
											? `If ${autoRule === "minimum" ? "every score" : "the average score"} meets the threshold, the evaluator accepts the model and the agent saves it to the project right away. If not, the evaluator sends the model back, and after two returns the decision is yours.`
											: "The agent saves the model to the project right after the build or evaluation, without your review."}{" "}
										You can undo the acceptance on the model page.
									</p>
								)}
							</>
						) : null}
					</div>
					{workflow ? (
						<p className={app.muted}>
							This applies to all models of the project. If you replace an agent that is already working, the new one starts
							its stage or sub-issue over.
						</p>
					) : null}
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={busy || uploads.length > 0 || !autoOk} aria-busy={busy || undefined}>
							{uploads.length ? "Uploading files" : "Save stages"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
