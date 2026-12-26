"use client";

import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Project, type ProjectTestBuilds, type TestBuild, type TestBuildPlan, type TestBuildRule} from "@/lib/api";
import {computersOf, osNames} from "@/lib/automation";
import {ago, fileSize, formatDateTime, listOrder, statusesFor} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {EXAMPLE, buildNote, buildStates, copyNote, isMoving, isOpen, latestBuilds} from "@/lib/test-builds";
import {useAutomation} from "./automation";
import {useIssuesChanged} from "./create-issue";
import {CommitLink} from "./measurements";
import {PageHeader} from "./page-header";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import issueStyles from "./issue.module.css";
import rows from "./measurements.module.css";
import stats from "./project-stats.module.css";
import styles from "./shipments.module.css";
import own from "./test-builds.module.css";

/** A computer that went away tells nobody: the page asks again this often, */
const REFRESH_MS = 30_000;
/** and this often while a result is on its way: how much has come is not announced. */
const MOVING_MS = 5_000;
const LOG_MS = 10_000;

/** Builds of a project for a person to try: what is built and when, who gets it, and how far each one is. */
export function TestBuildsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId)!;
	const [data, setData] = useState<ProjectTestBuilds | "loading" | "failed">("loading");
	const [editing, setEditing] = useState(false);
	const [log, setLog] = useState<TestBuild | null>(null);
	const load = useCallback(async () => {
		try {
			setData(await api.testBuilds(ws.slug, projectId));
		} catch {
			// A failed refresh keeps what is shown.
			setData(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, projectId]);
	const loaded = typeof data === "object" ? data : null;
	const moving = Boolean(loaded?.builds.some(isMoving));
	useEffect(() => {
		void load();
		const timer = setInterval(load, moving ? MOVING_MS : REFRESH_MS);
		return () => clearInterval(timer);
	}, [load, moving]);
	useIssuesChanged(load);

	const run = async (work: Promise<ProjectTestBuilds>, failure: string) => {
		try {
			setData(await work);
		} catch (cause) {
			toast.add({title: errorText(cause, failure), type: "error"});
		}
	};
	const plan = loaded?.plan;
	const rule = loaded?.rule;
	const ready = plan && !plan.error;
	const start = (name: string) => void run(api.createTestBuild(ws.slug, projectId, name), t("Could not start the build."));
	return (
		<>
			<PageHeader
				title={t("Test builds")}
				description={t("A computer builds the project when an issue comes to the status you choose. The result goes straight to your other computers over the local network.")}
				actions={
					ready && ws.isOwner ? (
						<Button variant={rule ? "outline" : undefined} onClick={() => setEditing(true)}>
							{rule ? t("Change##verb") : t("Set up")}
						</Button>
					) : null
				}
			/>
			{data === "loading" ? (
				<div aria-busy="true" aria-label={t("Loading builds")}>
					<Skeleton className={rows.skeleton} />
				</div>
			) : data === "failed" ? (
				<>
					<p className={app.muted}>{t("Could not load the builds.")}</p>
					<Button variant="outline" className={stats.retry} onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</>
			) : (
				<>
					{!data.plan ? (
						<Setup />
					) : data.plan.error ? (
						<p role="alert" className={app.muted}>
							{rich("The file <code>.domovoi/build.json</code> in commit {commitLink} has an error. {error}.", {code: text => <code>{text}</code>, commitLink: <CommitLink project={project} commit={data.plan.commit} />, error: data.plan.error})}
						</p>
					) : data.rule ? (
						<RuleRows rule={data.rule} plan={data.plan} builds={data.builds} onStart={ws.isOwner ? start : null} />
					) : (
						<p className={app.muted}>
							{ws.isOwner ? t("The project has a build file. Set up when to build and which computers get the result.") : t("An owner of the workspace has not set the builds up yet.")}
						</p>
					)}
					<div className={own.history}>
						{data.builds.map(build => (
							<BuildRow
								key={build.id}
								build={build}
								project={project}
								onStop={ws.isOwner && isOpen(build) ? () => void run(api.stopTestBuild(ws.slug, build.id), t("Could not stop the build.")) : null}
								onLog={ws.isOwner && build.startedAt ? () => setLog(build) : null}
							/>
						))}
					</div>
				</>
			)}
			{editing && plan ? (
				<RuleDialog project={project} plan={plan} rule={rule ?? null} onClose={() => setEditing(false)} onDone={setData} />
			) : null}
			{log ? <LogDialog build={log} onClose={() => setLog(null)} /> : null}
		</>
	);
}

/** How to make builds work for a project that has no file. */
function Setup() {
	return (
		<section className={app.stack} aria-label={t("How to set up test builds")}>
			<p className={app.muted}>
				{rich("Test builds are not set up yet. Add a <code>.domovoi/build.json</code> file to the project repository and push it. It lists the builds, the system of the computer that makes each one, its commands and the file or folder they make. The settings appear here once the Domovoi app on a computer with the project folder reads the file.", {code: text => <code>{text}</code>})}
			</p>
			<pre className={styles.code} tabIndex={0} aria-label={t("Example build.json file")}>
				{EXAMPLE}
			</pre>
			<p className={app.muted}>
				{t("Before the first build the app shows the commands and asks for permission. The result does not go through the server: the computers hand it over directly, so they must be in the same network.")}
			</p>
		</section>
	);
}

/** What is built, who gets it, and a button to build it now. */
function RuleRows({
	rule,
	plan,
	builds,
	onStart,
}: {
	rule: TestBuildRule;
	plan: TestBuildPlan;
	builds: TestBuild[];
	onStart: ((name: string) => void) | null;
}) {
	const ws = useWorkspace();
	const [automation] = useAutomation();
	const computers = automation ? computersOf(automation) : [];
	const status = rule.statusId ? ws.status(rule.statusId) : null;
	return (
		<section className={app.stack} aria-label={t("What is built")}>
			<p className={app.muted}>
				{status ? t("Built when an issue comes to “{name}”, from the newest commit of the main branch.", {name: status.name}) : t("Built only when you press the button, from the newest commit of the main branch.")}
			</p>
			<ul className={rows.rows}>
				{Object.entries(rule.builds).map(([name, ids]) => {
					const target = plan.builds.find(item => item.name === name);
					const names = ids.map(id => computers.find(item => item.id === id)?.name).filter(Boolean);
					const waits = builds.some(build => build.name === name && build.state === "waiting");
					return (
						<li key={name} className={`${styles.target} ${own.rule}`}>
							<div className={rows.main}>
								<span className={rows.when}>{name}</span>
								<span className={rows.quiet}>
									{!target
										? t("The project file has no such build any more.")
										: target.computers.length
											? t("Built by {computers}", {computers: target.computers.map(item => item.name).join(t(" or "))})
											: t("No {o} computer has the project folder set in the Domovoi app.", {o: osNames[target.os]})}
								</span>
							</div>
							<span className={rows.quiet}>{names.length ? t("Goes to {names}", {names: names.join(", ")}) : null}</span>
							{onStart && target ? (
								<Button variant="outline" size="sm" disabled={waits || !target.computers.length} aria-label={t("Build now: {name}", {name})} onClick={() => onStart(name)}>
									{t("Build now")}
								</Button>
							) : null}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function BuildRow({
	build,
	project,
	onStop,
	onLog,
}: {
	build: TestBuild;
	project: Project;
	onStop: (() => void) | null;
	onLog: (() => void) | null;
}) {
	return (
		<section className={styles.shipment} aria-label={`${build.name}, ${formatDateTime(build.createdAt)}`}>
			<div className={styles.head}>
				<p className={`${stats.about} ${styles.about}`}>
					<strong>{build.name}</strong>
					{build.commit ? (
						<>
							{" · "}
							<CommitLink project={project} commit={build.commit} />
						</>
					) : null}
					{" · "}
					<time dateTime={build.createdAt} title={formatDateTime(build.createdAt)}>
						{ago(build.createdAt)}
					</time>
				</p>
				<div className={styles.actions}>
					{onLog ? (
						<Button variant="ghost" size="sm" onClick={onLog}>
							{t("Log")}
						</Button>
					) : null}
					{onStop ? (
						<Button variant="outline" size="sm" onClick={onStop}>
							{t("Stop")}
						</Button>
					) : null}
				</div>
			</div>
			<BuildState build={build} />
			<IssueLinks build={build} />
		</section>
	);
}

function BuildState({build}: {build: TestBuild}) {
	const note = buildNote(build);
	return (
		<>
			<div className={styles.state}>
				<Badge variant={buildStates[build.state].tone}>{buildStates[build.state].label}</Badge>
				{build.computer ? <span className={rows.quiet}>{build.computer.name}</span> : null}
				{note ? <span className={rows.quiet}>{note}</span> : null}
				{build.state === "done" ? <span className={rows.quiet}>{fileSize(build.size)}</span> : null}
			</div>
			{build.copies.map(copy => (
				<p key={copy.computer.id} className={`${rows.quiet} ${own.line}`}>
					{copyNote(copy, build)}
				</p>
			))}
		</>
	);
}

function IssueLinks({build}: {build: TestBuild}) {
	const ws = useWorkspace();
	if (!build.issues.length) return null;
	return (
		<p className={`${rows.quiet} ${own.line}`}>
			{build.issues.map(({identifier, title}, i) => (
				<span key={identifier}>
					{i ? ", " : null}
					<Link href={`/w/${ws.slug}/issue/${identifier}`} title={title}>
						{identifier}
					</Link>
				</span>
			))}
		</p>
	);
}

/** On the page of an issue: the newest build of each kind that has its work. Nothing when there is none. */
export function IssueBuilds({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const [builds, setBuilds] = useState<TestBuild[]>([]);
	const load = useCallback(
		() => api.issueTestBuilds(ws.slug, identifier).then(({builds}) => setBuilds(latestBuilds(builds)), () => undefined),
		[ws.slug, identifier]
	);
	const moving = builds.some(isMoving);
	useEffect(() => {
		void load();
		if (!moving) return;
		const timer = setInterval(load, MOVING_MS);
		return () => clearInterval(timer);
	}, [load, moving]);
	useIssuesChanged(load, identifier);
	if (!builds.length) return null;
	return (
		<section className={issueStyles.section} aria-labelledby="builds-title">
			<div className={issueStyles.sectionHeader}>
				<h2 id="builds-title" className={issueStyles.h2}>
					{t("Test builds")}
				</h2>
				<Link href={`/w/${ws.slug}/test-builds?project=${builds[0].projectId}`} className={issueStyles.muted}>
					{t("All builds")}
				</Link>
			</div>
			{builds.map(build => (
				<div key={build.id} className={styles.shipment}>
					<strong>{build.name}</strong>
					<BuildState build={build} />
				</div>
			))}
		</section>
	);
}

function RuleDialog({
	project,
	plan,
	rule,
	onClose,
	onDone,
}: {
	project: Project;
	plan: TestBuildPlan;
	rule: TestBuildRule | null;
	onClose: () => void;
	onDone: (data: ProjectTestBuilds) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [automation] = useAutomation();
	const computers = automation ? computersOf(automation) : [];
	const pushed = Boolean(automation?.automation?.pushMain.includes(project.id));
	const [statusId, setStatusId] = useState(rule?.statusId ?? "");
	// A build that has left the project file leaves the settings too.
	const [chosen, setChosen] = useState<Record<string, string[]>>(() =>
		Object.fromEntries(plan.builds.filter(({name}) => rule?.builds[name]).map(({name}) => [name, rule!.builds[name]]))
	);
	const [saving, setSaving] = useState(false);
	const toggle = (name: string, computer: string, on: boolean) =>
		setChosen(({[name]: ids = [], ...rest}) => {
			const next = on ? [...ids, computer] : ids.filter(item => item !== computer);
			return next.length ? {...rest, [name]: next} : rest;
		});
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setSaving(true);
		try {
			// A computer may have been disconnected since.
			const known = Object.entries(chosen).map(([name, ids]) => [name, ids.filter(item => computers.some(({id}) => id === item))] as const);
			onDone(await api.setTestBuilds(ws.slug, project.id, {statusId: statusId || null, builds: Object.fromEntries(known.filter(([, ids]) => ids.length))}));
			onClose();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the settings. Try again.")), type: "error"});
			setSaving(false);
		}
	};
	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Test builds of “{name}”", {name: project.name})}</DialogTitle>
					<DialogDescription>{t("Choose when to build and which computers get each build. Without a computer a build is not made.")}</DialogDescription>
				</DialogHeader>
				<form id={id} className={app.form} onSubmit={event => void submit(event)}>
					<Field>
						<FieldLabel htmlFor={`${id}-status`}>{t("Build when an issue comes to")}</FieldLabel>
						<NativeSelect id={`${id}-status`} value={statusId} disabled={!pushed && !statusId} onChange={event => setStatusId(event.target.value)}>
							<NativeSelectOption value="">{t("Only when I press “Build now”")}</NativeSelectOption>
							{listOrder(statusesFor(ws.statuses, project, statusId))
								.filter(status => status.type !== "canceled")
								.map(status => (
									<NativeSelectOption key={status.id} value={status.id}>
										{status.name}
									</NativeSelectOption>
								))}
						</NativeSelect>
						{automation && !pushed ? (
							<FieldDescription>
								{rich("Builds take the main branch on the server. To build by status, turn on finishing work there for this project in <a>the agent settings</a>.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=projects`}>{text}</Link>})}
							</FieldDescription>
						) : null}
					</Field>
					{plan.builds.map(({name, os, computers: builders}) => (
						<fieldset key={name} className={styles.choices}>
							<legend>{t("Send “{name}” to", {name})}</legend>
							{builders.length ? null : (
								<p className={app.muted}>{t("No {o} computer has the project folder set in the Domovoi app, so nobody can build it yet.", {o: osNames[os]})}</p>
							)}
							{computers.map(computer => (
								<label key={computer.id} className={styles.choice}>
									<Checkbox checked={Boolean(chosen[name]?.includes(computer.id))} onCheckedChange={on => toggle(name, computer.id, on)} />
									<span>
										{computer.name}
										{computer.os ? <span className={rows.quiet}> · {osNames[computer.os]}</span> : null}
									</span>
								</label>
							))}
						</fieldset>
					))}
				</form>
				<DialogFooter>
					<Button variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button type="submit" form={id} disabled={saving || !automation}>
						{t("Save")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function LogDialog({build, onClose}: {build: TestBuild; onClose: () => void}) {
	const ws = useWorkspace();
	const [log, setLog] = useState<string | null>(null);
	useEffect(() => {
		const load = () => api.testBuildLog(ws.slug, build.id).then(({log}) => setLog(log), () => setLog(current => current ?? ""));
		void load();
		const timer = setInterval(load, LOG_MS);
		return () => clearInterval(timer);
	}, [ws.slug, build.id]);
	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent closeLabel={t("Close")} className={styles.logDialog}>
				<DialogHeader>
					<DialogTitle>{t("Log: {name}", {name: build.name})}</DialogTitle>
					<DialogDescription>{t("The last lines the commands printed.")}</DialogDescription>
				</DialogHeader>
				{log === null ? (
					<Skeleton className={rows.skeleton} />
				) : (
					<pre className={`${styles.code} ${styles.log}`} tabIndex={0} aria-label={t("Command output")}>
						{log || t("Nothing yet.")}
					</pre>
				)}
			</DialogContent>
		</Dialog>
	);
}
