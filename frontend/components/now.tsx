"use client";

import Link from "next/link";
import {FlagIcon, PlayIcon, SquareIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type ReactNode} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/ui/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Progress} from "@jourloy/00/ui/progress";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Automation, type Computer} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {
	formatGigabytes,
	jobHref,
	programName,
	queueStates,
	sortAsked,
	takenSlots,
	type Asked,
	type HeavyProgram,
	type Live,
	type LiveCommand,
	type LiveJob,
	type LiveRun,
} from "@/lib/live";
import {formatDuration, runKindNames} from "@/lib/runs";
import {PauseList} from "./agent-pauses";
import {ComputerState, useAutomation} from "./automation";
import {Confirm} from "./confirm";
import {UserAvatar} from "./icons";
import {PageHeader} from "./page-header";
import {Pulse} from "./pulse";
import {StoppedAgents} from "./stopped";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./now.module.css";

const POLL_MS = 3000;
const lostTitles: Record<LiveCommand["action"], (job: string) => string> = {
	stop: job => `Could not stop ${job}.`,
	wrapUp: job => `Could not ask ${job} to wrap up.`,
	start: job => `Could not start ${job}.`,
};
/** Answers without a word from the app before the page says so: the first ones only wake it up. */
const SILENT_POLLS = 5;

/** What the computer is doing, read again and again while the page is in sight; the app sends nothing otherwise. */
function useLive(computer: string, active: boolean) {
	const {slug} = useWorkspace();
	const [live, setLive] = useState<Live | null>(null);
	const [misses, setMisses] = useState(0);
	useEffect(() => {
		if (!active) return;
		let current = true;
		let timer: ReturnType<typeof setTimeout>;
		const ask = async () => {
			clearTimeout(timer);
			if (document.hidden) return;
			const next = await api.live(slug, computer).then(
				answer => answer.live,
				() => null
			);
			if (!current) return;
			// One lost answer does not empty the page.
			if (next) setLive(next);
			setMisses(count => (next ? 0 : count + 1));
			clearTimeout(timer);
			timer = setTimeout(ask, POLL_MS);
		};
		const onVisible = () => void ask();
		void ask();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			current = false;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [slug, computer, active]);
	const silent = misses >= SILENT_POLLS;
	return {live: active && !silent ? live : null, silent};
}

export function NowPage() {
	const ws = useWorkspace();
	const id = useId();
	const [state, reload] = useAutomation();
	const [picked, setPicked] = useState("");
	const computers = computersOf(state);
	// The main one goes first in the list; one that is on tells more than one that is off.
	const computer =
		computers.find(item => item.id === picked) ?? computers.find(item => item.online) ?? computers[0] ?? null;
	return (
		<>
			<PageHeader
				title="Now"
				description="What agents are doing on the computer with the Domovoi app, how loaded it is, and what is in the queue."
			/>
			{!state ? (
				<Skeleton className={styles.skeleton} />
			) : (
				<>
					{computers.length > 1 && computer ? (
						<Field className={styles.device}>
							<FieldLabel htmlFor={id}>Device</FieldLabel>
							<NativeSelect id={id} value={computer.id} onChange={event => setPicked(event.target.value)}>
								{computers.map(item => (
									<NativeSelectOption key={item.id} value={item.id}>
										{item.name}
										{item.online ? "" : " (offline)"}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</Field>
					) : null}
					<ComputerState automation={state.automation} computers={computer ? [computer] : []} onChange={reload} />
					{state.automation && ws.isOwner ? (
						<PauseList pauses={state.automation.pauses ?? []} onChange={reload} />
					) : null}
					<StoppedAgents />
					{computer?.online ? (
						<ComputerNow key={computer.id} computer={computer} automation={state.automation} />
					) : null}
					{computer ? <Pulse key={`pulse ${computer.id}`} computer={computer.id} /> : null}
				</>
			)}
		</>
	);
}

/** Who is busy with what on the computer, its load, the heavy programs and the queue. */
function ComputerNow({computer, automation}: {computer: Computer; automation: Automation | null}) {
	const ws = useWorkspace();
	const {live, silent} = useLive(computer.id, Boolean(computer.live));
	const [asked, setAsked] = useState<Asked[]>([]);

	useEffect(() => {
		if (!live || !asked.length) return;
		const {waiting, lost} = sortAsked(asked, live);
		if (waiting.length === asked.length) return;
		setAsked(waiting);
		for (const {action, job} of lost) {
			toast.add({
				title: lostTitles[action](job),
				description: "The app on the computer did not carry out the command. Try again.",
				type: "error",
			});
		}
	}, [live, asked]);

	const send = useCallback(
		async (command: LiveCommand) => {
			const item = {...command, at: Date.now()};
			setAsked(list => [...list, item]);
			try {
				await api.commandComputer(ws.slug, computer.id, command);
			} catch (cause) {
				setAsked(list => list.filter(other => other !== item));
				toast.add({title: errorText(cause, "Could not send the command to the computer."), type: "error"});
			}
		},
		[ws.slug, computer.id]
	);
	const isAsked = (action: LiveCommand["action"], job: string) =>
		asked.some(item => item.action === action && item.job === job);

	if (!computer.live)
		return (
			<p className={app.muted}>
				Update the Domovoi app on the computer: this version cannot show its work on the site.
			</p>
		);
	if (silent)
		return (
			<p className={app.muted} role="status">
				The app is not responding. The page will update by itself when the connection is back.
			</p>
		);
	if (!live) return <Skeleton className={styles.skeleton} />;
	return (
		<div className={styles.page}>
			<Running live={live} send={send} isAsked={isAsked} />
			<LoadWindow live={live} />
			<Queue live={live} maxRunsPerDay={automation?.maxRunsPerDay ?? null} send={send} isAsked={isAsked} />
		</div>
	);
}

type Commands = {
	send: (command: LiveCommand) => Promise<void>;
	isAsked: (action: LiveCommand["action"], job: string) => boolean;
};

/** An analysis has no number, only an id nobody reads. */
const jobName = (job: LiveJob) => (job.kind === "analysis" ? "Analysis" : job.id);

function JobHead({job, details, children}: {job: LiveJob; details?: ReactNode; children?: ReactNode}) {
	const ws = useWorkspace();
	const agent = ws.member(job.agentId);
	const project = ws.projects.find(item => item.id === job.projectId);
	return (
		<div className={styles.head}>
			<UserAvatar user={{id: job.agentId, name: agent?.name ?? "", kind: "app"}} size="sm" />
			<div className={styles.what}>
				<Link href={jobHref(ws.slug, job)} className={styles.title}>
					<span className={styles.number}>{jobName(job)}</span> {job.title}
				</Link>
				<span className={styles.meta}>
					{[agent?.name, runKindNames[job.kind] ?? job.kind, project?.name].filter(Boolean).join(" · ")}
					{details}
				</span>
			</div>
			{children}
		</div>
	);
}

function Running({live, send, isAsked}: {live: Live} & Commands) {
	const {isOwner} = useWorkspace();
	return (
		<AtmosphereWindow
			title="Running"
			titleAside={String(live.running.length)}
			className={styles.running}
			footer={
				isOwner && live.running.some(run => run.wrapUp) ? (
					<p>
						“Wrap up” interrupts the current step: the agent gets what it has started into working order, hands in
						the issue, and writes down what is left.
					</p>
				) : undefined
			}
		>
			{live.running.length ? (
				<ul className={styles.list}>
					{live.running.map(run => (
						<Run
							key={run.id}
							run={run}
							stopping={run.stopping || isAsked("stop", run.id)}
							wrapping={run.wrapUp === "asked" || isAsked("wrapUp", run.id)}
							send={send}
						/>
					))}
				</ul>
			) : (
				<p className={styles.empty}>No agents are working right now.</p>
			)}
		</AtmosphereWindow>
	);
}

function Run({
	run,
	stopping,
	wrapping,
	send,
}: {
	run: LiveRun;
	stopping: boolean;
	wrapping: boolean;
	send: Commands["send"];
}) {
	const {isOwner} = useWorkspace();
	return (
		<li className={styles.item}>
			<JobHead job={run} details={` · ${formatDuration(run.seconds * 1000)}`}>
				{run.waits && !stopping ? <Badge variant="warning">Waiting for a slot</Badge> : null}
				{isOwner && run.wrapUp && !stopping ? (
					<Button
						variant="outline"
						size="sm"
						className={styles.action}
						disabled={wrapping}
						aria-busy={wrapping || undefined}
						onClick={() => void send({action: "wrapUp", job: run.id})}
					>
						<FlagIcon aria-hidden="true" strokeWidth={1.5} />
						{wrapping ? "Wrapping up" : "Wrap up"}
					</Button>
				) : null}
				{isOwner ? (
					<Confirm
						trigger={
							<Button
								variant="outline"
								size="sm"
								className={styles.action}
								disabled={stopping}
								aria-busy={stopping || undefined}
							>
								<SquareIcon aria-hidden="true" strokeWidth={1.5} />
								{stopping ? "Stopping" : "Stop"}
							</Button>
						}
						title={run.kind === "analysis" ? "Stop the analysis?" : `Stop ${run.id}?`}
						description="The agent and the programs it started will close at once. In about a minute an agent may take this work again. To prevent that, pause it or move the issue to another status."
						action="Stop"
						onConfirm={() => void send({action: "stop", job: run.id})}
					/>
				) : null}
			</JobHead>
			{run.lines.length ? (
				// Reversed, it stays at its last line as new ones come.
				<div className={styles.log} tabIndex={0} role="region" aria-label={`Log: ${jobName(run)}`}>
					<pre>{run.lines.join("\n")}</pre>
				</div>
			) : null}
		</li>
	);
}

function Meter({label, percent, note}: {label: string; percent: number; note: string}) {
	return (
		<div className={styles.meter}>
			<span className={styles.meterLabel}>{label}</span>
			<strong>{Math.round(percent)}%</strong>
			<span className={styles.meta}>{note}</span>
			<Progress locale="en-US" value={percent} aria-label={label} />
		</div>
	);
}

const shortages = {memory: "the memory is taken", cpu: "the CPU is loaded", gpu: "the GPU is loaded"};

function LoadWindow({live: {load, heavy}}: {live: Live}) {
	const taken = takenSlots(heavy);
	const memory = `${formatGigabytes(load.memoryUsed)} of ${formatGigabytes(load.memoryTotal)} GB`;
	return (
		<AtmosphereWindow title="Computer" className={styles.load}>
			<div className={styles.meters}>
				<Meter label="CPU" percent={load.cpu} note={`Cores: ${load.cores}`} />
				{load.gpu === null ? null : <Meter label="GPU" percent={load.gpu} note="" />}
				<Meter
					label="Memory"
					percent={(load.memoryUsed / load.memoryTotal) * 100}
					note={load.swap ? `${memory}, swap ${formatGigabytes(load.swap)} GB` : memory}
				/>
			</div>
			<div className={styles.heavy}>
				<div className={styles.heavyHead}>
					<h2>Heavy programs</h2>
					<span className={styles.meta}>
						Slots in use: {taken} of {Math.max(heavy.slots, taken)}
					</span>
				</div>
				{heavy.shortOf ? (
					<p className={app.muted}>
						Slots: {heavy.slots} instead of {heavy.most}, because {shortages[heavy.shortOf]} by other programs.
					</p>
				) : null}
				{heavy.lowMemory ? <p className={app.muted}>The next program waits for free memory.</p> : null}
				{heavy.running.length || heavy.waiting.length ? (
					<ul className={styles.programs}>
						{heavy.running.map((item, index) => (
							<Program key={`run-${index}`} item={item} />
						))}
						{heavy.waiting.map((item, index) => (
							<Program key={`wait-${index}`} item={item} waits />
						))}
					</ul>
				) : (
					<p className={app.muted}>No game engines, Blender, or builds are running right now.</p>
				)}
			</div>
		</AtmosphereWindow>
	);
}

function Program({item, waits = false}: {item: HeavyProgram; waits?: boolean}) {
	const time = formatDuration(item.seconds * 1000);
	return (
		<li>
			<strong>{programName(item.program)}</strong>
			<span className={styles.number}>{item.job}</span>
			<span className={styles.meta}>
				{item.slots && item.slots > 1 ? `${item.slots} slots, ` : ""}
				{waits ? `waiting for a slot for ${time}` : item.limit ? `${time} of ${formatDuration(item.limit * 60_000)}` : time}
			</span>
		</li>
	);
}

function Queue({live, maxRunsPerDay, send, isAsked}: {live: Live; maxRunsPerDay: number | null} & Commands) {
	const {isOwner} = useWorkspace();
	const hidden = live.queueTotal - live.queue.length;
	const today = `Runs today: ${live.runsToday}${maxRunsPerDay === null ? "" : ` of ${maxRunsPerDay}`}.`;
	return (
		<AtmosphereWindow
			title="Queue"
			titleAside={String(live.queueTotal)}
			className={styles.queue}
			footer={
				<p>
					{hidden ? `More in the queue: ${hidden}. ` : ""}
					{today}
					{isOwner && live.queue.length
						? " “Start now” begins the work at once, even when paused or over the limits."
						: ""}
				</p>
			}
		>
			{live.queue.length ? (
				<ol className={styles.list}>
					{live.queue.map(item => {
						const starting = isAsked("start", item.id);
						const {label, tone} = queueStates[item.state];
						return (
							<li key={item.id} className={styles.item}>
								<JobHead job={item}>
									<Badge variant={tone}>{label}</Badge>
									{isOwner && item.state !== "no_folder" && item.state !== "elsewhere" ? (
										<Button
											variant="outline"
											size="sm"
											className={styles.action}
											disabled={starting}
											aria-busy={starting || undefined}
											onClick={() => void send({action: "start", job: item.id})}
										>
											<PlayIcon aria-hidden="true" strokeWidth={1.5} />
											{starting ? "Starting" : "Start now"}
										</Button>
									) : null}
								</JobHead>
							</li>
						);
					})}
				</ol>
			) : (
				<p className={styles.empty}>The queue is empty.</p>
			)}
		</AtmosphereWindow>
	);
}
