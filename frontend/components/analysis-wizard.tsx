"use client";

import {useSearchParams} from "next/navigation";
import {ArrowLeftIcon, ArrowRightIcon} from "lucide-react";
import {useEffect, useRef, useState, type ClipboardEvent, type FormEvent} from "react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereNumeral} from "@jourloy/00/components/AtmosphereNumeral";
import {AtmosphereWindow} from "@/components/cast/window";
import {Button} from "@/components/cast/button";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {card} from "@/components/cast/figures";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type ProjectType} from "@/lib/api";
import {
	analysisFileLimit,
	analysisLength,
	analysisSteps,
	analysisTextLimit,
	domainLabel,
	validDomainLabel,
	ideaFromNiche,
	markets,
	modes,
	profiles,
	readyAgents,
	type AnalysisBrief,
	type AnalysisMode,
} from "@/lib/analyses";
import {projectStateNames, projectTypeNames, projectTypeOrder} from "@/lib/format";
import {locale, rich, t} from "@/lib/language";
import {Availability, FromAnalysis} from "./analyses";
import {AnalysisArt} from "./analysis-art";
import {useAutomation} from "./automation";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {LabelMark} from "./label";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./analyses.module.css";
import draft from "./draft-files.module.css";
import wizard from "./project-wizard.module.css";

const planIcons = ["review", "analytics", "layers"] as const;
const descriptions = {
	get market() { return t("Find a niche. Agents compare competitors, study reviews and show what the audience is missing."); },
	get idea() { return t("Check your idea. Agents study demand, find similar projects and check the name."); },
	get decision() { return t("Decide whether to change a project. Agents compare both options and suggest how to test the conclusion."); },
};
const products = {
	game: {icon: "gamepad", get detail() { return t("Games for PC, consoles and phones"); }},
	app: {icon: "devices", get detail() { return t("Mobile and desktop apps"); }},
	site: {icon: "globe", get detail() { return t("Websites, directories and web services"); }},
	other: {icon: "project", get detail() { return t("Courses, services and other products"); }},
} as const;

function TextCount({count}: {count: number}) {
	const excess = count - analysisTextLimit;
	return excess > 0 ? (
		<FieldError>{t("The limit is 20,000 characters. Over by {excess}.", {excess: excess.toLocaleString(locale())})}</FieldError>
	) : (
		<FieldDescription>{count.toLocaleString(locale())} / 20,000</FieldDescription>
	);
}

export function NewAnalysis() {
	const params = useSearchParams();
	const from = params.get("from");
	const niche = params.get("niche");
	if (!from) return <Wizard />;
	return (
		<FromAnalysis key={from} id={from}>
			{data => {
				const initial = niche === null ? data.brief : ideaFromNiche(data, niche);
				return initial && <Wizard key={niche} initial={initial} from={data.id} />;
			}}
		</FromAnalysis>
	);
}

function Wizard({initial, from}: {initial?: AnalysisBrief; from?: string}) {
	const {slug, projects, member} = useWorkspace();
	const [automation] = useAutomation();
	const previous = initial?.mode === "decision" ? initial : undefined;
	const [projectId, setProjectId] = useState(previous?.projectId);
	const project = projects.find(item => item.id === projectId);
	const [step, setStep] = useState(!initial ? 0 : previous && !project ? 1 : 2);
	const [mode, setMode] = useState<AnalysisMode>(initial?.mode ?? (initial ? "idea" : "market"));
	const heading = useRef<HTMLHeadingElement>(null);
	const market = mode === "market";
	const decision = mode === "decision";
	const agents = automation ? readyAgents(automation, decision ? projectId : null) : [];
	const [choice, setChoice] = useState("");
	// An agent switched off since it was chosen falls back to any agent.
	const agentId = agents.some(agent => agent.id === choice) ? choice : "";
	const phases = [t("Analysis"), decision ? t("Project") : t("Type"), t("Request"), t("Start")];
	const [change, setChange] = useState(previous?.change ?? "");
	const [current, setCurrent] = useState(previous?.current ?? "");
	const research = initial?.mode === "market" ? initial : undefined;
	const concept = !initial?.mode ? initial : undefined;
	const [topic, setTopic] = useState(research?.topic ?? "");
	const [platform, setPlatform] = useState(research?.platform ?? "");
	const router = useRouter();
	const [type, setType] = useState<ProjectType>(initial?.type ?? "game");
	const source = concept?.type === type ? concept.source : undefined;
	const fromNiche = source && source.marketId === from;
	const [name, setName] = useState(concept?.name ?? "");
	const [custom, setCustom] = useState(
		concept && concept.domain !== domainLabel(concept.name) ? (concept.domain ?? "") : null
	);
	const [idea, setIdea] = useState(concept?.idea ?? "");
	const [notes, setNotes] = useState({
		market: research?.focus ?? "",
		idea: concept?.focus ?? "",
		decision: previous?.focus ?? "",
	});
	const focus = notes[mode];
	const [busy, setBusy] = useState(false);
	const drafts = useDraftFiles({
		identifier: null,
		enabled: step === 2 && !busy,
		maxFiles: analysisFileLimit,
	});
	const lengths = {
		idea: mode === "idea" ? analysisLength(idea) : 0,
		change: decision ? analysisLength(change) : 0,
		current: decision ? analysisLength(current) : 0,
		focus: analysisLength(focus),
	};
	const tooLong = Object.values(lengths).some(count => count > analysisTextLimit);
	const blocked = busy || drafts.uploading || !!drafts.trouble || tooLong;
	const [error, setError] = useState("");
	const domainInput = custom ?? domainLabel(name);
	const domain = domainInput.trim();
	const domainCheck = domain
		? type === "game" ? t(" Agents will check domains in the .com, .ru, .net, .app and .game.") : t(" Agents will check domains in the .com, .ru, .net, .app and .dev.")
		: "";
	const invalidDomain = !validDomainLabel(domain);

	const ready = decision
		? Boolean(project && change.trim())
		: market
			? Boolean(topic.trim())
			: Boolean(!invalidDomain && name.trim() && idea.trim());
	const category = markets[type];
	const game = project?.type === "game";
	const plan = decision
		? [
				t("What problem the change solves, what is already known and which assumptions are worth testing."),
				game ? t("What players gain and lose in their first and later games. How much effort each option takes.") : t("What users gain and lose. How much effort each option takes."),
				t("What is best to do now, and which signs after the test tell you to keep or drop the change."),
			]
		: [
				market
					? category.metrics
					: t("Exact and similar names, other projects and trademarks.{domainCheck}", {domainCheck}),
				market
					? t("What {audience} value, what they complain about and how often they mention each strength.", {audience: category.audience})
					: profiles[type].market,
				t("Where there is less competition, how to stand out and how to test demand. If there is enough data, agents estimate first-year profit."),
			];

	function paste(event: ClipboardEvent<HTMLFormElement>) {
		drafts.onPaste(event);
		const field = event.target;
		if (event.defaultPrevented || !(field instanceof HTMLTextAreaElement)) return;
		const text = event.clipboardData.getData("text/plain");
		// Chromium can spend minutes inserting thousands of line breaks one at a time.
		if (text.split("\n", 1001).length <= 1000) return;
		event.preventDefault();
		field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
		field.dispatchEvent(new Event("input", {bubbles: true}));
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (step !== 2 || blocked || !ready) return;
		setError("");
		setBusy(true);
		try {
			const {id} = await api.createAnalysis(
				slug,
				decision && project
					? {
							mode: "decision",
							projectId: project.id,
							current: current.trim(),
							change: change.trim(),
							focus: focus.trim(),
						}
					: market
						? {
								mode: "market",
								type,
								topic: topic.trim(),
								platform: platform.trim(),
								focus: focus.trim(),
							}
						: {
								type,
								name: name.trim(),
								idea: idea.trim(),
								focus: focus.trim(),
								domain,
								...(source && {
									source: {marketId: source.marketId, niche: source.niche},
								}),
							},
				drafts.files.map(file => file.id!),
				agentId || undefined
			);
			router.replace(`/w/${slug}/analysis/${id}`);
		} catch (cause) {
			setError(
				errorText(
					cause,
					t("Could not confirm that the analysis started. Check the list of reports before sending it again.")
				)
			);
			setBusy(false);
		}
	}

	useEffect(() => {
		heading.current?.focus({preventScroll: true});
	}, [step]);

	function go(next: number) {
		setError("");
		setStep(next);
		window.scrollTo({top: 0});
	}

	const choices = decision
		? projects.map(item => ({
				id: item.id,
				name: item.name,
				color: item.color,
				icon: item.icon,
				detail: [item.type && projectTypeNames[item.type], projectStateNames[item.state]]
					.filter(Boolean)
					.join(" · "),
				select: () => setProjectId(item.id),
			}))
		: projectTypeOrder.map(value => ({
				id: value,
				name: projectTypeNames[value],
				color: "blue" as const,
				...products[value],
				select: () => setType(value),
			}));
	const subject = decision ? (project?.name ?? t("Project unavailable")) : projectTypeNames[type];
	const title = [
		t("What do you want to find out?"),
		decision ? t("Choose a project") : t("What do you want to create?"),
		{market: t("Which market should agents study?"), idea: t("Describe your idea"), decision: t("What do you want to change?")}[mode],
	][step];
	const lead = [
		t("Working through a decision needs a project. You can study a market or an idea without one."),
		decision
			? t("Agents will use the description and details from the project.")
			: t("{mode}. The product type decides where agents look for data and what they compare.", {mode: modes[mode]}),
		`${modes[mode]} · ${subject}${initial ? `. ${t("The previous report will not change.")}` : ""}`,
	][step];

	return (
		<div className={styles.page}>
			<nav className={wizard.steps} aria-label={t("Analysis steps")}>
				<Link
					className={wizard.back}
					href={`/w/${slug}/analysis${from ? "/" + from : ""}${fromNiche ? "#niche-" + source.niche : ""}`}
				>
					<ArrowLeftIcon aria-hidden="true" size={16} /> {from ? t("Back to report") : t("All reports")}
				</Link>
				<ol>
					{phases.map((label, i) => {
						const content = (
							<>
								<span className={`${wizard.stepIndex} ${styles.index}`}>0{i + 1}</span>
								{label}
							</>
						);
						return (
							<li
								key={label}
								data-state={i < step ? "done" : i === step ? "current" : undefined}
								aria-current={i === step ? "step" : undefined}
							>
								{i < step ? (
									<button type="button" disabled={busy} onClick={() => go(i)}>
										{content}
										<span className={app.srOnly}> {t("— go back")}</span>
									</button>
								) : (
									<span>{content}</span>
								)}
							</li>
						);
					})}
				</ol>
			</nav>
			<div className={`${wizard.step} ${styles.step}`} key={step}>
				<header className={wizard.stepHeader}>
					<AtmosphereNumeral
						value={`0${step + 1}`}
						aria-hidden="true"
						className={wizard.numeral}
					/>
					<div className={app.headerText}>
						<h1 className={app.h1} ref={heading} tabIndex={-1}>
							{title}
						</h1>
						<p className={app.lead}>{lead}</p>
					</div>
				</header>
				{step === 0 ? (
					<div className={`${wizard.fields} ${styles.cards}`}>
						{(["market", "idea", "decision"] as const).map(value => (
							<button
								key={value}
								{...card}
								type="button"
								className={`${wizard.tile} ${styles.card}`}
								onClick={() => {
									setMode(value);
									go(1);
								}}
							>
								<AnalysisArt mode={value} />
								<span className={styles.cardCopy}>
									<span className={app.h2}>
										{modes[value]}
										<ArrowRightIcon aria-hidden="true" strokeWidth={1.5} />
									</span>
									<span>{descriptions[value]}</span>
								</span>
							</button>
						))}
					</div>
				) : null}
				{step === 1 ? (
					<>
						{decision && !projects.length ? (
							<p>
								{rich("There are no projects here yet. <a>Create a project</a> to work through a decision.", {a: text => <Link href={`/w/${slug}/projects`}>{text}</Link>})}
							</p>
						) : null}
						{decision && projectId && !project && projects.length ? (
							<p className={styles.notice}>{t("The previous project is unavailable. Choose another one.")}</p>
						) : null}
						<div className={`${wizard.fields} ${styles.types}`}>
							{choices.map(item => (
								<button
									key={item.id}
									{...card}
									type="button"
									className={`${wizard.tile} ${styles.product}`}
									onClick={() => {
										item.select();
										go(2);
									}}
								>
									<LabelMark color={item.color} icon={item.icon} place="title" />
									<span className={wizard.tileName}>{item.name}</span>
									<span className={wizard.tileDetail}>{item.detail}</span>
								</button>
							))}
						</div>
						<div className={`${wizard.actions} ${styles.actions}`}>
							<AtmosphereCast className={wizard.actionsCast}>
							<Button variant="outline" onClick={() => go(0)}>
								<ArrowLeftIcon aria-hidden="true" />{" "}{t("Back")}
							</Button>
							</AtmosphereCast>
						</div>
					</>
				) : null}
				{step === 2 ? (
					<div className={styles.split}>
						<form className={app.stack} onSubmit={submit} onPaste={busy ? undefined : paste}>
							<div className={wizard.fields}>
								{decision ? (
									<>
										{project?.description ? (
											<details className={styles.brief}>
												<summary>{t("Project description")}</summary>
												<p>{project.description}</p>
											</details>
										) : null}
										<Field>
											<FieldLabel htmlFor="analysis-change">
												{t("What you propose")}
											</FieldLabel>
											<Textarea
												id="analysis-change"
												rows={4}
												required
												disabled={busy}
												aria-invalid={lengths.change > analysisTextLimit}
												value={change}
												onChange={e => setChange(e.target.value)}
												placeholder={
													game
														? t("Should every game use one permanent map?")
														: t("What do you want to change in the project, and why?")
												}
											/>
											<TextCount count={lengths.change} />
										</Field>
										<Field>
											<FieldLabel htmlFor="analysis-current">
												{t("How it works now")}
											</FieldLabel>
											<Textarea
												id="analysis-current"
												rows={3}
												disabled={busy}
												aria-invalid={lengths.current > analysisTextLimit}
												value={current}
												onChange={e => setCurrent(e.target.value)}
												placeholder={
													game
														? t("At the start of each game, the world is generated from a new seed.")
														: t("What does the user do, and what difficulties do they run into?")
												}
											/>
											<TextCount count={lengths.current} />
											<FieldDescription>
												{t("Optional. Add details that the project description does not have.")}
											</FieldDescription>
										</Field>
									</>
								) : market ? (
									<>
										<Field>
											<FieldLabel htmlFor="analysis-topic">{t("Area")}</FieldLabel>
											<Input
												id="analysis-topic"
												required
												disabled={busy}
												maxLength={120}
												value={topic}
												onChange={e => setTopic(e.target.value)}
												placeholder={category.topic}
											/>
										</Field>
										<Field>
											<FieldLabel htmlFor="analysis-platform">{t("Platform")}</FieldLabel>
											<Input
												id="analysis-platform"
												disabled={busy}
												maxLength={120}
												value={platform}
												onChange={e => setPlatform(e.target.value)}
												placeholder={category.platforms.join(", ")}
												list="platforms"
											/>
											<datalist id="platforms">
												{category.platforms.map(item => (
													<option key={item} value={item} />
												))}
											</datalist>
											<FieldDescription>
												{t("Leave this empty to compare several platforms.")}
											</FieldDescription>
										</Field>
									</>
								) : (
									<>
										{fromNiche ? (
											<FieldDescription>
												{t("The name of the niche is filled in for the check. You can replace it with your own.")}
											</FieldDescription>
										) : null}
										<div className={styles.pair}>
											<Field>
												<FieldLabel htmlFor="analysis-name">{t("Name##of a thing")}</FieldLabel>
												<Input
													id="analysis-name"
													required
													disabled={busy}
													maxLength={120}
													value={name}
													onChange={e => setName(e.target.value)}
												/>
											</Field>
											<Field>
												<FieldLabel htmlFor="analysis-domain">
													{t("Domain name (optional)")}
												</FieldLabel>
												<Input
													id="analysis-domain"
													disabled={busy}
													maxLength={63}
													value={domainInput}
													placeholder={t("Latin letters, without .com")}
													autoCapitalize="none"
													aria-invalid={invalidDomain}
													aria-describedby={
														invalidDomain ? "domain-help" : undefined
													}
													onChange={e =>
														setCustom(e.target.value.toLowerCase())
													}
												/>
											</Field>
										</div>
										{invalidDomain ? (
											<FieldError id="domain-help">
												{t("Enter Latin letters or digits. Hyphens are allowed only inside the name.")}
											</FieldError>
										) : null}
										<Field>
											<FieldLabel htmlFor="analysis-idea">{t("Idea")}</FieldLabel>
											<Textarea
												id="analysis-idea"
												rows={5}
												required
												disabled={busy}
												aria-invalid={lengths.idea > analysisTextLimit}
												value={idea}
												onChange={e => setIdea(e.target.value)}
												placeholder={profiles[type].idea}
											/>
											<TextCount count={lengths.idea} />
										</Field>
									</>
								)}
								<Field>
									<FieldLabel htmlFor={`analysis-focus-${mode}`}>
										{decision
											? t("What matters in the choice")
											: market
												? type === "game"
													? t("Genre, audience and constraints")
													: t("Audience and constraints")
												: t("Audience, market and constraints")}
									</FieldLabel>
									<Textarea
										className={styles.focus}
										id={`analysis-focus-${mode}`}
										rows={2}
										disabled={busy}
										aria-invalid={lengths.focus > analysisTextLimit}
										value={focus}
										onChange={e => setNotes({...notes, [mode]: e.target.value})}
										placeholder={
											decision
												? game
													? t("I want new players to find their feet faster and friends to have a reason to come back.")
													: t("The goal, the constraints or what must not be lost")
												: market
													? category.focus
													: profiles[type].focus
										}
									/>
									<TextCount count={lengths.focus} />
									<FieldDescription>
										{decision
											? t("Optional. Agents will compare the options by these criteria.")
											: t("To estimate profit, agents can use the price and currency, sales volume, first-year costs including launch, and the cost per sale. Add what you know.")}
									</FieldDescription>
								</Field>
								{agents.length ? (
									<Field>
										<FieldLabel htmlFor="analysis-agent">{t("Agent")}</FieldLabel>
										<NativeSelect
											id="analysis-agent"
											disabled={busy}
											value={agentId}
											onChange={event => setChoice(event.target.value)}
										>
											<NativeSelectOption value="">
												{t("Any available")}
											</NativeSelectOption>
											{agents.map(agent => (
												<NativeSelectOption key={agent.id} value={agent.id}>
													{member(agent.id)?.name ?? t("Agent")}
												</NativeSelectOption>
											))}
										</NativeSelect>
										<FieldDescription>
											{t("The chosen agent does every stage. If you do not choose one, the stages are split between the enabled agents.")}
										</FieldDescription>
									</Field>
								) : null}
							</div>
							<fieldset
								className={drafts.dropping ? draft.dropping : undefined}
								disabled={busy}
							>
								<legend className={app.srOnly}>{t("Attachments")}</legend>
								<DraftFiles drafts={drafts} />
								{drafts.limitError ? <FieldError>{drafts.limitError}</FieldError> : null}
								<FieldDescription>
									{t("Up to {analysisFileLimit} files, 500 MB each. You can drag them here or paste them from the clipboard. Agents and workspace members will see the files.", {analysisFileLimit})}
								</FieldDescription>
							</fieldset>
							<Availability
								mode={mode}
								skipDomains={mode === "idea" && !domain}
								hasFiles={drafts.files.length > 0}
								agentId={agentId || null}
								projectId={decision ? projectId : null}
							/>
							<p className={app.muted}>
								{decision ? t("Agents get the project details and your request. They search with general keywords. Access to the project files is not needed. Do not include confidential data. Workspace members will see the report.") : market ? t("Agents use keywords to search public sources. Do not include confidential data. Workspace members will see the report.") : t("Agents use the name and keywords to search public sources. Do not include confidential data. Workspace members will see the report.")}
							</p>
							{drafts.trouble || error ? (
								<FieldError>{drafts.trouble || error}</FieldError>
							) : null}
							<div className={`${wizard.actions} ${styles.actions}`}>
								<AtmosphereCast className={wizard.actionsCast}>
								<Button
									type="button"
									variant="outline"
									disabled={busy}
									onClick={() => go(1)}
								>
									<ArrowLeftIcon aria-hidden="true" />
									{t("Back")}
								</Button>
								<Button type="submit" disabled={blocked || !ready}>
									{drafts.uploading
										? t("Uploading files…")
										: busy
											? t("Sending…")
											: t("Start analysis")}
									<ArrowRightIcon aria-hidden="true" />
								</Button>
								</AtmosphereCast>
							</div>
						</form>
						<AtmosphereWindow title={t("What agents will check")} bodyClassName={styles.plan} padded>
							{Object.values(analysisSteps[mode]).map((label, index) => (
								<div key={label}>
									<AtmosphereIcon name={planIcons[index]} size={32} />
									<strong>{label}</strong>
									<p>{plan[index]}</p>
								</div>
							))}
							<p className={app.muted}>
								{t("Each analysis creates a separate report. Finished reports stay in the list unchanged.")}
							</p>
						</AtmosphereWindow>
					</div>
				) : null}
			</div>
		</div>
	);
}
