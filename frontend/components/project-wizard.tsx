"use client";

/*
 * A project that agents create is set up on a page of its own, one step at a time: the idea, what it is made with, the stages and
 * their agents. The last step plays the plan while the project is created (`project-launch.tsx`).
 */
import {ArrowLeftIcon, ArrowRightIcon} from "lucide-react";
import {useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from "react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereNumeral} from "@jourloy/00/components/AtmosphereNumeral";
import {AtmosphereWindow} from "@/components/cast/window";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Switch} from "@jourloy/00/ui/switch";
import {Textarea} from "@jourloy/00/ui/textarea";
import {AtmosphereCast, atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {picked, sheet} from "@/components/cast/figures";
import {Link, useRouter} from "@/components/navigation";
import type {ProjectDraft} from "@/lib/analyses";
import {
	api,
	errorText,
	type BuildSetup,
	type BuildStage,
	type GamePlatform,
	type Member,
	type ProjectType,
} from "@/lib/api";
import {
	buildDefaults,
	buildScopes,
	buildStageNames,
	plannedStages,
	scopeText,
	type BuildSize,
} from "@/lib/builds";
import {
	count,
	gamePlatformNames,
	gamePlatformOrder,
	projectTypeNames,
	projectTypeOrder,
} from "@/lib/format";
import {defaultProjectLook, type LabelLook} from "@/lib/labels";
import {rich, t} from "@/lib/language";
import {canDraw} from "@/lib/models";
import {
	engineNames,
	frameworkNames,
	languageNames,
	type Framework,
	type GameEngine,
	type Language,
} from "@/lib/stack";
import {useAutomation} from "./automation";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar} from "./icons";
import {LabelLookPicker, LabelMark} from "./label";
import {NoArtistDialog, fileIds, referenceLimit} from "./own-references";
import {ProjectLaunch, stageIcons, type LaunchStage} from "./project-launch";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";
import styles from "./project-wizard.module.css";

const steps = [
	{
		get name() { return t("Idea"); },
		get title() { return t("Describe the idea"); },
		get lead() { return t("Agents start with the name and the description. Describe what you want to get and attach files if they help."); },
	},
	{
		get name() { return t("Basics"); },
		get title() { return t("Project type and scope"); },
		get lead() { return t("Choose the project type and the scope of work. You can leave the technologies to the agent."); },
	},
	{
		get name() { return t("Agents"); },
		get title() { return t("Stages and agents"); },
		get lead() { return t("Turn on the stages you need and assign agents. The assignee does the build and the demo."); },
	},
	{get name() { return t("Launch"); }},
] as const;

type Step = 0 | 1 | 2 | 3;

const typeDetails: Record<ProjectType, string> = {
	get game() { return t("Engine, languages, and platforms"); },
	get app() { return t("Framework and languages"); },
	get site() { return t("Framework and languages"); },
	get other() { return t("For example, a script or a utility"); },
};

const entries = <T extends string>(names: Record<T, string>, order = Object.keys(names) as T[]) =>
	order.map(value => ({value, label: names[value] as ReactNode}));

/** No animation under reduced motion and under the common pause of 00. */
function still() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.getAttribute("data-a00-motion") === "paused"
	);
}

const tile = (chosen: boolean, disabled?: boolean) =>
	atmosphereCastProps(chosen ? "foil" : "paper", {radius: 12, hover: chosen || disabled ? undefined : "foil"});

/**
 * Options as tiles or chips: radios for one value, checkboxes for several. The inputs stay real and only look different, so the
 * keyboard and screen readers work as with any form.
 */
function Choices<T extends string | number | null>({
	label,
	options,
	isChosen,
	onPick,
	multiple,
	look = "chip",
	hint,
}: {
	label: ReactNode;
	options: {value: T; label: ReactNode; detail?: ReactNode; disabled?: boolean}[];
	isChosen: (value: T) => boolean;
	onPick: (value: T) => void;
	multiple?: boolean;
	look?: "chip" | "tile";
	hint?: ReactNode;
}) {
	const name = useId();
	return (
		<fieldset className={styles.choices}>
			<legend className={styles.legend}>{label}</legend>
			<div {...(look === "chip" && sheet)} className={look === "tile" ? styles.tiles : styles.chips}>
				{options.map((option, place) => (
					<label
						key={String(option.value)}
						{...(look === "tile" ? tile(isChosen(option.value), option.disabled) : picked(isChosen(option.value)))}
						className={look === "tile" ? styles.tile : styles.chip}
					>
						<input
							type={multiple ? "checkbox" : "radio"}
							name={name}
							checked={isChosen(option.value)}
							disabled={option.disabled}
							onChange={() => onPick(option.value)}
						/>
						{look === "tile" ? (
							<>
								<span className={styles.tileIndex} aria-hidden="true">
									{String(place + 1).padStart(2, "0")}
								</span>
								<span className={styles.tileName}>{option.label}</span>
								{option.detail ? (
									<span className={styles.tileDetail}>{option.detail}</span>
								) : null}
							</>
						) : (
							option.label
						)}
					</label>
				))}
			</div>
			{hint ? <p className={app.muted}>{hint}</p> : null}
		</fieldset>
	);
}

function AgentName({agent}: {agent: Member}) {
	return (
		<>
			<UserAvatar user={agent} size="sm" />
			{agent.name}
		</>
	);
}

/** One agent of the list, or several with `multiple`. */
function AgentChoice({
	label,
	agents,
	value,
	onChange,
}: {
	label: string;
	agents: Member[];
	value: string | null;
	onChange: (id: string) => void;
}) {
	return (
		<Choices
			label={label}
			options={agents.map(agent => ({value: agent.id, label: <AgentName agent={agent} />}))}
			isChosen={id => id === value}
			onPick={onChange}
		/>
	);
}

/** A stage of the build on the rail of the agents step; an optional one has a switch, its settings show while it is on. */
function StageCard({
	place,
	stage,
	title,
	text,
	on = true,
	onToggle,
	instead,
	children,
}: {
	place: number;
	stage: BuildStage;
	title: string;
	text: ReactNode;
	on?: boolean;
	onToggle?: (on: boolean) => void;
	/** Shows while the stage is off. */
	instead?: ReactNode;
	children?: ReactNode;
}) {
	const id = useId();
	return (
		<li className={styles.stageCard} data-on={on || undefined}>
			<span className={styles.stageMarker} aria-hidden="true">
				{String(place).padStart(2, "0")}
			</span>
			<div {...(on ? sheet : {})} className={styles.stageBody}>
				<div className={styles.stageHead}>
					<AtmosphereIcon name={stageIcons[stage]} size={32} motion="hover" />
					<h3 className={`${app.h3} ${styles.stageTitle}`} id={id}>
						{title}
					</h3>
					{onToggle ? (
						<Switch checked={on} onCheckedChange={onToggle} aria-labelledby={id} />
					) : null}
				</div>
				<p className={styles.stageText}>{text}</p>
				{on && children ? <div className={styles.stageSettings}>{children}</div> : null}
				{on ? null : instead}
			</div>
		</li>
	);
}

function ReportStage({draft}: {draft: ProjectDraft}) {
	const {slug} = useWorkspace();
	const reports = `/w/${slug}/analysis`;
	return (
		<StageCard
			place={1}
			stage="analysis"
			title={draft.marketId ? t("Finished reports") : t("Finished report")}
			text={
				draft.marketId
					? t("Agents will read both reports in full and use the findings in the plan and during development. No new market analysis is needed.")
					: t("Agents will read the idea report in full and use it during development. No new market analysis is needed.")
			}
		>
			<div className={app.chips}>
				{draft.marketId ? (
					<Link href={`${reports}/${draft.marketId}`} target="_blank">{t("Market analysis")}</Link>
				) : null}
				<Link href={`${reports}/${draft.analysisId}`} target="_blank">{t("Idea analysis")}</Link>
			</div>
		</StageCard>
	);
}

/** A person's step between the stages of agents: the build waits for their decision. */
function Checkpoint({text}: {text: string}) {
	return (
		<li className={styles.checkpoint}>
			<span className={styles.checkpointMark} aria-hidden="true" />
			<AtmosphereIcon name="review" size={16} motion="never" />
			{text}
		</li>
	);
}

/** The project as the steps make it: the real card of what will be created, beside the form. */
function Preview({
	step,
	look,
	name,
	description,
	stack,
	stages,
	member,
}: {
	step: Step;
	look: LabelLook;
	name: string;
	description: string;
	stack: string[];
	stages: LaunchStage[];
	member: (id: string) => Member | undefined;
}) {
	return (
		<AtmosphereWindow
			as="div"
			title={t("New project")}
			titleAside={t("step {step} of 3", {step: step + 1})}
			className={styles.preview}
			footer={count(stages.length, ["stage", "stages"])}
		>
			<div className={styles.previewBody}>
				<div className={styles.previewName}>
					<LabelMark {...look} place="title" />
					<span className={name.trim() ? undefined : styles.placeholder}>
						{name.trim() || t("Untitled")}
					</span>
				</div>
				<p
					className={
						description.trim()
							? styles.previewText
							: `${styles.previewText} ${styles.placeholder}`
					}
				>
					{description.trim() || t("The description will appear here")}
				</p>
				{stack.length ? (
					<div className={styles.badges}>
						{stack.map(item => (
							<Badge key={item} variant="outline">
								{item}
							</Badge>
						))}
					</div>
				) : null}
				<ol className={styles.previewStages} aria-label={t("Stages")}>
					{stages.map(({stage, by}, place) => (
						<li key={stage}>
							<span className={styles.previewIndex}>
								{String(place + 1).padStart(2, "0")}
							</span>
							<span className={styles.previewStage}>{buildStageNames[stage]}</span>
							<span className={styles.previewWho}>
								{by.length ? (
									by.map(id => (
										<UserAvatar key={id} user={member(id) ?? null} size="sm" />
									))
								) : (
									<span className={styles.you}>{t("you")}</span>
								)}
							</span>
						</li>
					))}
				</ol>
			</div>
		</AtmosphereWindow>
	);
}

export function ProjectWizard({initial}: {initial?: ProjectDraft}) {
	const from = initial?.analysisId;
	const ws = useWorkspace();
	const router = useRouter();
	const nameId = useId();
	const descriptionId = useId();
	const scopeId = useId();
	const heading = useRef<HTMLHeadingElement>(null);

	const [step, setStep] = useState<Step>(0);
	const [leaving, setLeaving] = useState<"forward" | "back" | null>(null);
	const [direction, setDirection] = useState<"forward" | "back">("forward");
	/** After a try to go on, what keeps the step from being done shows and follows the fields; the API's refusal shows once. */
	const [tried, setTried] = useState(false);
	const [refusal, setRefusal] = useState<string | null>(null);

	// The idea
	const [name, setName] = useState(initial?.name ?? "");
	const [description, setDescription] = useState(initial?.description ?? "");
	const [look, setLook] = useState<LabelLook>(defaultProjectLook);
	const [materials, setMaterials] = useState("");
	/** The window about the references is open: after the stage was switched off, or before the project is created. */
	const [asking, setAsking] = useState<"switch" | "create" | null>(null);
	const [skipped, setSkipped] = useState(false);
	const drafts = useDraftFiles({
		text: materials,
		onTextChange: setMaterials,
		identifier: null,
		enabled: !asking,
	});
	const own = useDraftFiles({identifier: null, enabled: Boolean(asking), maxFiles: referenceLimit});

	// What it is made with
	const [type, setType] = useState<ProjectType | null>(initial?.type ?? null);
	const [size, setSize] = useState<BuildSize | null>(null);
	const [customScope, setCustomScope] = useState("");
	const [engine, setEngine] = useState<GameEngine | null>(null);
	const [framework, setFramework] = useState<Framework | null>(null);
	const [languages, setLanguages] = useState<Language[]>([]);
	const [platforms, setPlatforms] = useState<GamePlatform[]>(initial?.platforms ?? []);
	const game = type === "game";
	const software = type === "app" || type === "site";

	// The stages and their agents
	const [automation] = useAutomation();
	const agents = ws.members.filter(
		member =>
			member.kind === "app" &&
			automation?.automation?.agents.some(agent => agent.id === member.id && agent.enabled)
	);
	const artists = agents.filter(canDraw);
	const [team, setTeam] = useState(false);
	const [analysis, setAnalysis] = useState(false);
	const [references, setReferences] = useState<boolean>();
	const [review, setReview] = useState<boolean>();
	const [allowModels, setAllowModels] = useState(false);
	const [analyst, setAnalyst] = useState<string | null>(null);
	const [artist, setArtist] = useState<string | null>(null);
	const [builder, setBuilder] = useState<string | null>(null);
	const [workers, setWorkers] = useState<string[]>([]);
	const [maxWorkers, setMaxWorkers] = useState<number>();
	const [reviewer, setReviewer] = useState<string | null>(null);
	const [modelArtist, setModelArtist] = useState<string | null>(null);
	const [modeler, setModeler] = useState<string | null>(null);
	/** The chosen agent while it is still enabled, otherwise the first one that fits. */
	const pick = (id: string | null, from: Member[]) =>
		from.some(agent => agent.id === id) ? id : (from[0]?.id ?? null);
	// References are on by default when someone can draw them, as they were in the dialog.
	const referencesOn = (references ?? true) && artists.length > 0;
	const builderId = pick(builder, agents);
	const defaults = buildDefaults(size, builderId);
	const planning = team || defaults.workers.length > 0;
	const reviewOn = review ?? defaults.review;
	const assignments = team
		? workers.filter(id => agents.some(agent => agent.id === id))
		: defaults.workers;
	const setup: BuildSetup = {
		scope: scopeText(type, size, customScope),
		analysisId: from,
		analystId: !from && analysis ? pick(analyst, agents) : null,
		artistId: referencesOn ? pick(artist, artists) : null,
		referenceIds: referencesOn ? [] : fileIds(own),
		builderId: builderId ?? "",
		workers: assignments,
		maxWorkers: planning ? (maxWorkers ?? defaults.maxWorkers) : 0,
		reviewerId: reviewOn ? pick(reviewer, agents) : null,
		allowModels,
		modelArtistId: allowModels ? pick(modelArtist ?? (referencesOn ? artist : null), artists) : null,
		modelerId: allowModels ? pick(modeler ?? builderId, agents) : null,
	};
	const stages = plannedStages(setup);

	const [launch, setLaunch] = useState<{
		state: "pending" | "done" | "failed";
		id?: string;
		error?: string;
	}>();

	const stack = [
		type ? projectTypeNames[type] : null,
		type && buildScopes[type].find(option => option.value === size)?.label,
		game && engine ? engineNames[engine] : null,
		software && framework ? frameworkNames[framework] : null,
		...languages.map(language => languageNames[language]),
		...(game ? platforms.map(platform => gamePlatformNames[platform]) : []),
	].filter((item): item is string => Boolean(item));

	// The heading of a new step takes the focus, so a screen reader starts reading there.
	useEffect(() => {
		if (step < 3 && !leaving) heading.current?.focus({preventScroll: true});
	}, [step, leaving]);

	const go = (next: Step) => {
		setTried(false);
		setRefusal(null);
		const way = next > step ? "forward" : "back";
		setDirection(way);
		window.scrollTo({top: 0, behavior: still() ? "auto" : "smooth"});
		if (still()) {
			setStep(next);
			return;
		}
		setLeaving(way);
		window.setTimeout(() => {
			setLeaving(null);
			setStep(next);
		}, 240);
	};

	/** What keeps the step from being done, in words. */
	const trouble = (at: Step): string | null => {
		if (at === 0) {
			if (!name.trim()) return t("Enter a project name.");
			if (!description.trim()) return t("Describe what you want to get.");
			if (drafts.uploading) return t("Wait for the files to upload.");
			return drafts.trouble;
		}
		if (at === 1) {
			if (!type) return t("Choose a project type.");
			if (!size) return t("Choose the scope of work.");
			return setup.scope ? null : t("Describe the scope of work.");
		}
		if (!automation?.automation || !builderId) return t("Turn on at least one agent in the settings.");
		if (team && (!setup.workers.length || setup.workers.length > 6))
			return t("Choose one to six assignees.");
		if (allowModels && !setup.modelArtistId)
			return t("Turn on Codex or Antigravity for 3D references.");
		if (!referencesOn && own.uploading) return t("Wait for the files to upload.");
		return referencesOn ? null : own.trouble;
	};

	const create = async (referenceIds: string[]) => {
		setLaunch({state: "pending"});
		try {
			const result = await api.createProject(ws.slug, {
				name: name.trim(),
				description: [description.trim(), drafts.finalText().trim()]
					.filter(Boolean)
					.join("\n\n"),
				...look,
				type,
				engine: game ? engine : null,
				framework: software ? framework : null,
				languages,
				platforms: game ? platforms : [],
				build: {...setup, referenceIds},
			});
			await ws.reload().catch(() => {});
			setLaunch({state: "done", id: result.project.id});
		} catch (cause) {
			setLaunch({
				state: "failed",
				error: errorText(cause, t("Could not create the project. Try again.")),
			});
		}
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const problem = trouble(step);
		setTried(true);
		if (problem) return;
		if (step === 2) {
			if (referencesOn || own.files.length || skipped) start();
			else setAsking("create");
			return;
		}
		go((step + 1) as Step);
	};

	const start = (referenceIds = setup.referenceIds) => {
		void create(referenceIds);
		go(3);
	};

	if (step === 3 && launch) {
		return (
			<ProjectLaunch
				look={look}
				name={name.trim()}
				stack={stack}
				stages={stages}
				member={ws.member}
				state={launch.state}
				error={launch.error}
				note={
					ws.isOwner
						? t("Choose the project folder in the Domovoi app, and the agents will start working.")
						: t("The workspace owner has to turn the project on in the agent settings and choose its folder in the app.")
				}
				onOpen={() => launch.id && router.push(`/w/${ws.slug}/projects/${launch.id}`)}
				onBack={() => {
					setDirection("back");
					setRefusal(launch.error ?? null);
					setLaunch(undefined);
					setStep(2);
				}}
			/>
		);
	}

	const current = steps[step as 0 | 1 | 2];
	const error = (tried && trouble(step)) || refusal;
	const ready = automation?.automation && agents.length > 0;
	const action =
		step < 2
			? t("Next")
			: setup.analystId
				? t("Start market analysis")
				: setup.artistId
					? t("Request references")
					: t("Create project");

	return (
		<div className={styles.wizard}>
			<nav className={styles.steps} aria-label={t("Project creation steps")}>
				<Link href={from ? `/w/${ws.slug}/analysis/${from}` : `/w/${ws.slug}/projects`} className={styles.back}>
					<ArrowLeftIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{from ? t("Back to report") : t("Projects")}
				</Link>
				<ol>
					{steps.map((item, place) => (
						<li
							key={item.name}
							data-state={place < step ? "done" : place === step ? "current" : undefined}
							aria-current={place === step ? "step" : undefined}
						>
							{place < step ? (
								<button type="button" onClick={() => go(place as Step)}>
									<span className={styles.stepIndex}>
										{String(place + 1).padStart(2, "0")}
									</span>
									{item.name}
									<span className={app.srOnly}> {t("— done, go back")}</span>
								</button>
							) : (
								<span>
									<span className={styles.stepIndex}>
										{String(place + 1).padStart(2, "0")}
									</span>
									{item.name}
								</span>
							)}
						</li>
					))}
				</ol>
			</nav>

			<div className={styles.layout}>
				<form
					key={step}
					className={styles.step}
					data-leaving={leaving ?? undefined}
					data-direction={direction}
					onSubmit={submit}
					onPaste={step === 0 ? drafts.onPaste : undefined}
					noValidate
				>
					<header className={styles.stepHeader}>
						<AtmosphereNumeral
							value={String(step + 1).padStart(2, "0")}
							aria-hidden="true"
							className={styles.numeral}
						/>
						<div className={app.headerText}>
							<h1 className={app.h1} ref={heading} tabIndex={-1}>
								{current.title}
							</h1>
							<p className={app.lead}>{current.lead}</p>
						</div>
					</header>

					<div className={styles.fields}>
						{step === 0 ? (
							<>
								<div className={styles.nameRow}>
									<LabelLookPicker
										label={t("Project color and icon")}
										value={look}
										onChange={change => setLook(value => ({...value, ...change}))}
									/>
									<Field>
										<FieldLabel htmlFor={nameId}>{t("Name##of a thing")}</FieldLabel>
										<Input
											id={nameId}
											value={name}
											maxLength={80}
											autoComplete="off"
											onChange={event => setName(event.target.value)}
										/>
									</Field>
								</div>
								<Field>
									<FieldLabel htmlFor={descriptionId}>{t("What do you want to get?")}</FieldLabel>
									<Textarea
										id={descriptionId}
										value={description}
										className={drafts.dropping ? draft.dropping : styles.brief}
										rows={8}
										maxLength={10000}
										placeholder={t("For example, a game about a garden. The player plants trees and gathers the harvest.")}
										onChange={event => setDescription(event.target.value)}
									/>
									<DraftFiles drafts={drafts} />
								</Field>
							</>
						) : null}

						{step === 1 ? (
							<>
								<Choices
									look="tile"
									label={t("Project type")}
									options={projectTypeOrder.map(value => ({
										value,
										label: projectTypeNames[value],
										detail: typeDetails[value],
									}))}
									isChosen={value => value === type}
									onPick={value => {
										setType(value);
										setSize(null);
										setCustomScope("");
									}}
								/>
								{type ? (
									<Choices
										look="tile"
										label={t("Scope of work")}
										options={buildScopes[type]}
										isChosen={value => value === size}
										onPick={setSize}
									/>
								) : null}
								{size === "custom" ? (
									<Field>
										<FieldLabel htmlFor={scopeId}>
											{t("What should be ready?")}
										</FieldLabel>
										<Textarea
											id={scopeId}
											value={customScope}
											rows={4}
											maxLength={2000}
											onChange={event => setCustomScope(event.target.value)}
										/>
									</Field>
								) : null}
								{game ? (
									<Choices
										label={t("Engine")}
										options={[
											{value: null, label: t("Not chosen")},
											...entries(engineNames),
										]}
										isChosen={value => value === engine}
										onPick={setEngine}
									/>
								) : null}
								{software ? (
									<Choices
										label={t("Framework")}
										options={[
											{value: null, label: t("Not chosen")},
											...entries(frameworkNames),
										]}
										isChosen={value => value === framework}
										onPick={setFramework}
									/>
								) : null}
								{type ? (
									<Choices
										multiple
										label={t("Languages")}
										options={entries(languageNames)}
										isChosen={value => languages.includes(value)}
										onPick={value =>
											setLanguages(list =>
												list.includes(value)
													? list.filter(item => item !== value)
													: [...list, value]
											)
										}
									/>
								) : null}
								{game ? (
									<Choices
										multiple
										label={t("Platforms")}
										options={entries(gamePlatformNames, gamePlatformOrder)}
										isChosen={value => platforms.includes(value)}
										onPick={value =>
											setPlatforms(list =>
												list.includes(value)
													? list.filter(item => item !== value)
													: [...list, value]
											)
										}
									/>
								) : null}
							</>
						) : null}

						{step === 2 ? (
							ready ? (
								<>
									<Choices
										look="tile"
										label={t("Who creates the project")}
										options={[
											{
												value: "solo",
												label: t("One agent"),
												detail: t("One assignee builds the whole project"),
											},
											{
												value: "team",
												label: t("Orchestrator and team"),
												detail: t("The orchestrator splits the work between subagents"),
											},
										]}
										isChosen={value => (value === "team") === team}
										onPick={value => setTeam(value === "team")}
									/>
									<ol className={styles.rail} aria-label={t("Stages")}>
										{initial ? (
											<ReportStage draft={initial} />
										) : (
											<StageCard
												place={1}
												stage="analysis"
												title={t("Market analysis")}
												text={t("The analyst compares similar projects and suggests how to stand out.")}
												on={analysis}
												onToggle={setAnalysis}
											>
												<AgentChoice
													label={t("Analyst")}
													agents={agents}
													value={setup.analystId}
													onChange={setAnalyst}
												/>
											</StageCard>
										)}
										{setup.analystId ? (
											<Checkpoint text={t("You discuss the findings and choose a direction")} />
										) : null}
										<StageCard
											place={2}
											stage="references"
											title={t("References")}
											text={
												!referencesOn && own.files.length ? (
													t("Agents will work from your references: {n} file.|Agents will work from your references: {n} files.", {n: own.files.length})
												) : artists.length ? (
													t("The artist draws how the project will look. The build starts when you accept the references.")
												) : (
													<>
														{rich("Codex and Antigravity draw references. Turn on one of them in the <a>agent settings</a>.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=team`}>{text}</Link>})}
													</>
												)
											}
											on={referencesOn}
											onToggle={
												artists.length
													? on => {
															setReferences(on);
															setSkipped(false);
															if (!on) setAsking("switch");
														}
													: undefined
											}
											instead={
												<div className={styles.own}>
													<Button
														type="button"
														variant="outline"
														size="sm"
														onClick={() => setAsking("switch")}
													>
														{own.files.length ? t("Change files") : t("Upload your own")}
													</Button>
												</div>
											}
										>
											<AgentChoice
												label={t("Artist")}
												agents={artists}
												value={setup.artistId}
												onChange={setArtist}
											/>
										</StageCard>
										{referencesOn ? (
											<Checkpoint text={t("You review and accept the references")} />
										) : null}
										<StageCard
											place={3}
											stage="building"
											title={planning ? t("Plan and build") : t("Build")}
											text={
												team
													? t("The orchestrator makes a plan and hands out tasks. One assignee may get several tasks, and subagents take turns in a shared folder.")
													: planning
														? t("The assignee makes a plan and does each task in a separate session, then puts the whole project together.")
														: t("The assignee builds the project and records a demo.")
											}
										>
											<AgentChoice
												label={team ? t("Orchestrator") : t("Assignee")}
												agents={agents}
												value={builderId}
												onChange={setBuilder}
											/>
											{team ? (
												<Choices
													multiple
													label={t("Assignees")}
													options={agents.map(agent => ({
														value: agent.id,
														label: <AgentName agent={agent} />,
													}))}
													isChosen={id => workers.includes(id)}
													onPick={id =>
														setWorkers(list =>
															list.includes(id)
																? list.filter(item => item !== id)
																: [...list, id]
														)
													}
												/>
											) : null}
											{planning ? (
												<Choices
													label={t("Maximum tasks")}
													options={[1, 2, 3, 4, 5, 6].map(value => ({
														value,
														label: String(value),
													}))}
													isChosen={value => value === setup.maxWorkers}
													onPick={setMaxWorkers}
												/>
											) : null}
										</StageCard>
										<StageCard
											place={4}
											stage="assets"
											title={t("3D models")}
											text={
												artists.length
													? t("The artist prepares references, and the modeler saves the model in the project. The assignee can create models without this stage too.")
													: t("Codex and Antigravity draw 3D references. The assignee can create models without this stage too.")
											}
											on={allowModels}
											onToggle={artists.length ? setAllowModels : undefined}
										>
											<AgentChoice
												label={t("Who draws 3D references")}
												agents={artists}
												value={setup.modelArtistId}
												onChange={setModelArtist}
											/>
											<AgentChoice
												label={t("Who creates 3D models")}
												agents={agents}
												value={setup.modelerId}
												onChange={setModeler}
											/>
										</StageCard>
										<StageCard
											place={5}
											stage="review"
											title={t("Build evaluation")}
											text={
												automation.criteria
													? t("{build}. A separate agent checks each criterion, and the demo needs every score to be above 8 of 10.", {build: automation.criteria.build.map(item => t(item.name)).join(" · ")})
													: t("A separate agent checks each criterion, and the demo needs every score to be above 8 of 10.")
											}
											on={reviewOn}
											onToggle={setReview}
										>
											<AgentChoice
												label={t("Evaluator")}
												agents={agents}
												value={setup.reviewerId}
												onChange={setReviewer}
											/>
										</StageCard>
										<StageCard
											place={6}
											stage="demo"
											title={t("Demo")}
											text={team ? t("The orchestrator shows the finished project in screenshots and a video.") : t("The assignee shows the finished project in screenshots and a video.")}
										/>
									</ol>
								</>
							) : (
								<p className={app.muted}>
									{!automation
										? t("Loading the agent settings…")
										: t("Connect the Domovoi app and turn on at least one agent.")}{" "}
									<Link href={`/w/${ws.slug}/settings?tab=team`}>
										{t("Agent settings")}
									</Link>
								</p>
							)
						) : null}
					</div>

					<footer className={styles.actions}>
						<AtmosphereCast className={styles.actionsCast}>
						{error ? <FieldError className={styles.error}>{error}</FieldError> : null}
						{step > 0 ? (
							<Button
								type="button"
								variant="outline"
								onClick={() => go((step - 1) as Step)}
							>
								<ArrowLeftIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Back")}
							</Button>
						) : null}
						<Button type="submit" disabled={Boolean(leaving) || (step === 2 && !ready)}>
							{step === 0 && drafts.uploading ? t("Uploading files") : action}
							{step < 2 ? <ArrowRightIcon aria-hidden="true" strokeWidth={1.5} /> : null}
						</Button>
						</AtmosphereCast>
					</footer>
				</form>

				{asking ? (
					<NoArtistDialog
						drafts={own}
						artists={artists}
						action={asking === "create" ? t("Create project with files") : t("Use files")}
						onArtist={id => {
							setArtist(id);
							setReferences(true);
							setAsking(null);
						}}
						onUse={() => {
							setAsking(null);
							if (asking === "create") start();
						}}
						onSkip={() => {
							own.files.forEach(own.remove);
							setSkipped(true);
							setAsking(null);
							if (asking === "create") start([]);
						}}
						onClose={() => setAsking(null)}
					/>
				) : null}

				<aside className={styles.aside} aria-label={t("What you will get")}>
					<Preview
						step={step}
						look={look}
						name={name}
						description={description}
						stack={stack}
						stages={stages}
						member={ws.member}
					/>
				</aside>
			</div>
		</div>
	);
}
