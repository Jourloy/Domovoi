"use client";

import {RocketIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Project, type ProjectShipments, type Shipment, type ShipmentPlan, type ShipmentTarget} from "@/lib/api";
import {osNames} from "@/lib/automation";
import {ago, formatDateTime} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {EXAMPLE, shipmentIssue, shipmentStates, targetNote, targetStates} from "@/lib/shipments";
import {Confirm} from "./confirm";
import {useCreateIssue, useIssuesChanged} from "./create-issue";
import {CommitLink} from "./measurements";
import {PageHeader} from "./page-header";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import rows from "./measurements.module.css";
import stats from "./project-stats.module.css";
import styles from "./shipments.module.css";

/** A computer that went away tells nobody: the page asks again this often. */
const REFRESH_MS = 30_000;
const LOG_MS = 10_000;

/** The releases of a project: one button sends a commit to the computers that build it, the rows show how far they are. */
export function ShipmentsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId)!;
	const [data, setData] = useState<ProjectShipments | "loading" | "failed">("loading");
	const [choosing, setChoosing] = useState(false);
	const [log, setLog] = useState<{shipment: Shipment; target: ShipmentTarget} | null>(null);
	const load = useCallback(async () => {
		try {
			setData(await api.shipments(ws.slug, projectId));
		} catch {
			// A failed refresh keeps what is shown.
			setData(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, projectId]);
	useEffect(() => {
		void load();
		const timer = setInterval(load, REFRESH_MS);
		return () => clearInterval(timer);
	}, [load]);
	useIssuesChanged(load);

	const loaded = typeof data === "object" ? data : null;
	const plan = loaded?.plan;
	const busy = loaded?.shipments.some(item => item.state === "running");
	return (
		<>
			<PageHeader
				title={t("Releases")}
				description={t("Computers build the same commit, each for its own system, and send the builds where the project's commands lead.")}
				actions={
					plan && !plan.error && ws.isOwner ? (
						<Button disabled={busy} title={busy ? t("A release is already running") : undefined} onClick={() => setChoosing(true)}>
							<RocketIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Release")}
						</Button>
					) : null
				}
			/>
			{data === "loading" ? (
				<div aria-busy="true" aria-label={t("Loading releases")}>
					<Skeleton className={rows.skeleton} />
				</div>
			) : data === "failed" ? (
				<>
					<p className={app.muted}>{t("Could not load the releases.")}</p>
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
							{rich("The file <code>.domovoi/release.json</code> in commit {commitLink} has an error. {error}.", {code: text => <code>{text}</code>, commitLink: <CommitLink project={project} commit={data.plan.commit} />, error: data.plan.error})}
						</p>
					) : data.shipments.length ? null : (
						<p className={app.muted}>
							{rich("No releases yet. The next one will be commit {commitLink}.", {commitLink: <CommitLink project={project} commit={data.plan.commit} />})}
						</p>
					)}
					<div>
						{data.shipments.map(item => (
							<ShipmentRow
								key={item.id}
								shipment={item}
								project={project}
								busy={Boolean(busy)}
								onChange={setData}
								onLog={target => setLog({shipment: item, target})}
							/>
						))}
					</div>
				</>
			)}
			{choosing && plan ? (
				<ShipDialog project={project} plan={plan} onClose={() => setChoosing(false)} onDone={setData} onStale={load} />
			) : null}
			{log ? <LogDialog {...log} onClose={() => setLog(null)} /> : null}
		</>
	);
}

/** How to make the button work for a project that has no file. */
function Setup() {
	return (
		<section className={app.stack} aria-label={t("How to set up releases")}>
			<p className={app.muted}>
				{rich("Releases are not set up yet. Add a <code>.domovoi/release.json</code> file to the project repository. It lists the platforms, the computer system for each, and the commands that build and send the build. Then push the commit. The “Release” button appears once the Domovoi app on a computer with the project folder reads the file.", {code: text => <code>{text}</code>})}
			</p>
			<pre className={styles.code} tabIndex={0} aria-label={t("Example release.json file")}>
				{EXAMPLE}
			</pre>
			<p className={app.muted}>
				{rich("In <code>channels</code>, list where releases can go, for example Steam branches. Do not put passwords or keys in the file: sign in to SteamCMD or any other service on each computer yourself. Before the first run the app shows the commands and asks for permission.", {code: text => <code>{text}</code>})}
			</p>
		</section>
	);
}

function ShipmentRow({
	shipment,
	project,
	busy,
	onChange,
	onLog,
}: {
	shipment: Shipment;
	project: Project;
	busy: boolean;
	onChange: (data: ProjectShipments) => void;
	onLog: (target: ShipmentTarget) => void;
}) {
	const ws = useWorkspace();
	const create = useCreateIssue();
	const [sending, setSending] = useState(false);
	const run = async (work: () => Promise<void>, failure: string) => {
		setSending(true);
		try {
			await work();
		} catch (cause) {
			toast.add({title: errorText(cause, failure), type: "error"});
		} finally {
			setSending(false);
		}
	};
	const failed = shipment.targets.filter(target => target.state === "failed");
	const state = shipmentStates[shipment.state];
	return (
		<section className={styles.shipment} aria-label={t("Release {dateTime}", {dateTime: formatDateTime(shipment.createdAt)})}>
			<div className={styles.head}>
				<Badge variant={state.tone}>{state.label}</Badge>
				<p className={`${stats.about} ${styles.about}`}>
					<CommitLink project={project} commit={shipment.commit} />
					{shipment.channel ? ` · ${shipment.channel}` : null}
					{` · ${shipment.creator.name}, `}
					<time dateTime={shipment.createdAt} title={formatDateTime(shipment.createdAt)}>
						{ago(shipment.createdAt)}
					</time>
				</p>
				{ws.isOwner ? (
					<div className={styles.actions}>
						{shipment.state === "running" ? (
							<Confirm
								trigger={
									<Button variant="outline" size="sm" disabled={sending}>
										{t("Stop")}
									</Button>
								}
								title={t("Stop the release?")}
								description={t("The commands will be interrupted. What has already been sent stays in place. You can start the stopped platforms again.")}
								action={t("Stop release")}
								onConfirm={() =>
									void run(async () => onChange(await api.stopShipment(ws.slug, shipment.id)), t("Could not stop the release."))
								}
							/>
						) : null}
						{failed.length ? (
							<Button
								variant="outline"
								size="sm"
								disabled={sending}
								onClick={() =>
									void run(async () => {
										const logs = await Promise.all(
											failed.map(async target => ({target, log: (await api.shipmentLog(ws.slug, shipment.id, target.id)).log}))
										);
										create({projectId: project.id, ...shipmentIssue(shipment, logs)});
									}, t("Could not read the log."))
								}
							>
								{t("Create issue")}
							</Button>
						) : null}
						{shipment.state === "failed" || shipment.state === "stopped" ? (
							<Button
								variant="outline"
								size="sm"
								disabled={sending || busy}
								onClick={() =>
									void run(async () => onChange(await api.retryShipment(ws.slug, shipment.id)), t("Could not retry the release."))
								}
							>
								{t("Try again")}
							</Button>
						) : null}
					</div>
				) : null}
			</div>
			<ul className={rows.rows}>
				{shipment.targets.map(target => (
					<TargetRow key={target.id} target={target} stopped={shipment.state !== "running"} onLog={ws.isOwner ? () => onLog(target) : null} />
				))}
			</ul>
		</section>
	);
}

function TargetRow({target, stopped, onLog}: {target: ShipmentTarget; stopped: boolean; onLog: (() => void) | null}) {
	const outputs = Object.entries(target.outputs);
	// A check waits for platforms that will not be built until the release is tried again.
	const idle = target.state === "waiting" && stopped;
	const note = idle ? t("Not started: some platforms are not ready.") : targetNote(target);
	return (
		<li className={styles.target}>
			<div className={rows.main}>
				<span className={rows.when}>{target.name}</span>
				<span className={rows.quiet}>{target.computer ? `${target.computer.name} · ${osNames[target.os]}` : osNames[target.os]}</span>
			</div>
			<div className={styles.state}>
				<Badge variant={targetStates[target.state].tone}>{targetStates[target.state].label}</Badge>
				{note ? <span className={rows.quiet}>{note}</span> : null}
				{outputs.map(([name, value]) => (
					<span key={name} className={rows.quiet}>
						{name}: {value}
					</span>
				))}
			</div>
			{onLog && target.startedAt ? (
				<Button variant="ghost" size="sm" aria-label={t("Log: {name}", {name: target.name})} onClick={onLog}>
					{t("Log")}
				</Button>
			) : null}
		</li>
	);
}

function ShipDialog({
	project,
	plan,
	onClose,
	onDone,
	onStale,
}: {
	project: Project;
	plan: ShipmentPlan;
	onClose: () => void;
	onDone: (data: ProjectShipments) => void;
	onStale: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const id = useId();
	const builds = plan.targets.filter(target => !target.check);
	const check = plan.targets.find(target => target.check);
	const [channel, setChannel] = useState(plan.channels[0] ?? null);
	const [skipped, setSkipped] = useState<string[]>([]);
	const [sending, setSending] = useState(false);
	const chosen = builds.filter(target => target.computer && !skipped.includes(target.name)).map(target => target.name);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setSending(true);
		try {
			onDone(await api.createShipment(ws.slug, project.id, {sha: plan.commit.sha, channel, targets: chosen}));
			onClose();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not start the release. Try again.")), type: "error"});
			// The project may have a newer commit: the dialog shows it before the next try.
			await onStale();
			setSending(false);
		}
	};
	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Release “{name}”", {name: project.name})}</DialogTitle>
					<DialogDescription>
						{rich("Latest pushed commit: {commitLink}, {ago}.", {commitLink: <CommitLink project={project} commit={plan.commit} />, ago: ago(plan.commit.at)})}
					</DialogDescription>
				</DialogHeader>
				<form id={id} className={app.form} onSubmit={event => void submit(event)}>
					{plan.channels.length ? (
						<Field>
							<FieldLabel htmlFor={`${id}-channel`}>{t("Where to")}</FieldLabel>
							<NativeSelect id={`${id}-channel`} value={channel ?? ""} onChange={event => setChannel(event.target.value)}>
								{plan.channels.map(name => (
									<NativeSelectOption key={name} value={name}>
										{name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</Field>
					) : null}
					<fieldset className={styles.choices}>
						<legend>{t("Platforms")}</legend>
						{builds.map(({name, os, computer}) => (
							<label key={name} className={styles.choice} data-disabled={computer ? undefined : ""}>
								<Checkbox
									disabled={!computer}
									checked={chosen.includes(name)}
									onCheckedChange={on => setSkipped(list => (on ? list.filter(item => item !== name) : [...list, name]))}
								/>
								<span>
									{name}
									<br />
									<span className={rows.quiet}>
										{!computer
											? t("No {o} computer has the project folder set in the Domovoi app.", {o: osNames[os]})
											: computer.online
												? computer.name
												: t("{name} is offline: the build starts when it comes back", {name: computer.name})}
									</span>
								</span>
							</label>
						))}
					</fieldset>
					{check ? (
						<p className={app.muted}>
							{check.computer
								? t("After all platforms: “{name}” on “{name2}”.", {name: check.name, name2: check.computer.name})
								: t("The “{name}” step has no {o} computer, so the release cannot start.", {name: check.name, o: osNames[check.os]})}
						</p>
					) : null}
				</form>
				<DialogFooter>
					<Button variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button type="submit" form={id} disabled={sending || !chosen.length || Boolean(check && !check.computer)}>
						{t("Release")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function LogDialog({shipment, target, onClose}: {shipment: Shipment; target: ShipmentTarget; onClose: () => void}) {
	const ws = useWorkspace();
	const [log, setLog] = useState<string | null>(null);
	useEffect(() => {
		const load = () => api.shipmentLog(ws.slug, shipment.id, target.id).then(({log}) => setLog(log), () => setLog(current => current ?? ""));
		void load();
		const timer = setInterval(load, LOG_MS);
		return () => clearInterval(timer);
	}, [ws.slug, shipment.id, target.id]);
	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent closeLabel={t("Close")} className={styles.logDialog}>
				<DialogHeader>
					<DialogTitle>{t("Log: {name}", {name: target.name})}</DialogTitle>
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
