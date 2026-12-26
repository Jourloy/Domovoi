"use client";

import {FlagIcon, PlayIcon, SquareIcon} from "lucide-react";
import {useCallback, useEffect, useId, useMemo, useState, type ReactNode} from "react";
import {picked as working} from "@/components/cast/figures";
import {AtmosphereWindow} from "@/components/cast/window";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from "@/components/cast/dropdown-menu";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Progress} from "@jourloy/00/ui/progress";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Automation, type Computer} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {locale, t} from "@/lib/language";
import {
	formatGigabytes,
	jobHref,
	programName,
	queueStates,
	sharedQueue,
	sortAsked,
	takenSlots,
	type Asked,
	type HeavyProgram,
	type Live,
	type LiveCommand,
	type LiveJob,
	type LiveRun,
	type SharedJob,
	type Told,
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
	stop: job => t("Could not stop {job}.", {job}),
	wrapUp: job => t("Could not ask {job} to wrap up.", {job}),
	start: job => t("Could not start {job}.", {job}),
};
/** Answers without a word from the app before the page says so: the first ones only wake it up. */
const SILENT_POLLS = 5;

/** What the computers are doing, read again and again while the page is in sight; the apps send nothing otherwise. */
function useLive(computers: Computer[]) {
	const {slug} = useWorkspace();
	const [told, setTold] = useState<Record<string, {live: Live | null; misses: number}>>({});
	const key = computers.map(computer => computer.id).join();
	useEffect(() => {
		const ids = key ? key.split(",") : [];
		let current = true;
		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		const ask = async (id: string) => {
			clearTimeout(timers.get(id));
			if (document.hidden) return;
			const next = await api.live(slug, id).then(
				answer => answer.live,
				() => null
			);
			if (!current) return;
			// One lost answer does not empty the page.
			setTold(all => ({
				...all,
				[id]: next ? {live: next, misses: 0} : {live: all[id]?.live ?? null, misses: (all[id]?.misses ?? 0) + 1},
			}));
			clearTimeout(timers.get(id));
			timers.set(id, setTimeout(() => void ask(id), POLL_MS));
		};
		const askAll = () => ids.forEach(id => void ask(id));
		askAll();
		document.addEventListener("visibilitychange", askAll);
		return () => {
			current = false;
			timers.forEach(timer => clearTimeout(timer));
			document.removeEventListener("visibilitychange", askAll);
		};
	}, [slug, key]);
	return useMemo(() => {
		const ids = key ? key.split(",") : [];
		const silent = ids.filter(id => (told[id]?.misses ?? 0) >= SILENT_POLLS);
		const lives = ids.flatMap((id): Told[] => {
			const live = told[id]?.live;
			return live && !silent.includes(id) ? [{id, live}] : [];
		});
		return {told: lives, silent, loading: lives.length + silent.length < ids.length};
	}, [told, key]);
}

export function NowPage() {
	const ws = useWorkspace();
	const id = useId();
	const [state, reload] = useAutomation();
	const [picked, setPicked] = useState("");
	const computers = computersOf(state);
	const online = computers.filter(item => item.online);
	// The main one goes first in the list; one that is on tells more than one that is off.
	const computer = computers.find(item => item.id === picked) ?? online[0] ?? computers[0] ?? null;
	return (
		<>
			<PageHeader
				title={t("Now")}
				description={t("What agents are doing on the computers with the Domovoi app, how loaded they are, and what is in the queue.")}
			/>
			{!state ? (
				<Skeleton className={styles.skeleton} />
			) : (
				<>
					<ComputerState automation={state.automation} computers={computers} onChange={reload} />
					{state.automation && ws.isOwner ? (
						<PauseList pauses={state.automation.pauses ?? []} onChange={reload} />
					) : null}
					<StoppedAgents />
					{online.length ? (
						<ComputersNow computers={online} several={computers.length > 1} automation={state.automation} />
					) : null}
					{computers.length > 1 && computer ? (
						<Field className={styles.device}>
							<FieldLabel htmlFor={id}>{t("Load over a day on")}</FieldLabel>
							<NativeSelect id={id} value={computer.id} onChange={event => setPicked(event.target.value)}>
								{computers.map(item => (
									<NativeSelectOption key={item.id} value={item.id}>
										{item.name}
										{item.online ? "" : t(" (offline)")}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</Field>
					) : null}
					{computer ? <Pulse key={`pulse ${computer.id}`} computer={computer.id} /> : null}
				</>
			)}
		</>
	);
}

/** Who is busy with what on the computers, the queue they share, and the load and the heavy programs of each. */
function ComputersNow({
	computers,
	several,
	automation,
}: {
	computers: Computer[];
	/** The workspace has more than one, so each is named. */
	several: boolean;
	automation: Automation | null;
}) {
	const ws = useWorkspace();
	const {told, silent, loading} = useLive(computers.filter(computer => computer.live));
	const [asked, setAsked] = useState<Asked[]>([]);
	const nameOf = (id: string) => computers.find(computer => computer.id === id)?.name ?? "";

	useEffect(() => {
		if (!told.length || !asked.length) return;
		const {waiting, lost} = sortAsked(asked, told);
		if (waiting.length === asked.length) return;
		setAsked(waiting);
		for (const {action, job} of lost) {
			toast.add({
				title: lostTitles[action](job),
				description: t("The app on the computer did not carry out the command. Try again."),
				type: "error",
			});
		}
	}, [told, asked]);

	const send = useCallback(
		async (computer: string, command: LiveCommand) => {
			const item = {...command, computer, at: Date.now()};
			setAsked(list => [...list, item]);
			try {
				await api.commandComputer(ws.slug, computer, command);
			} catch (cause) {
				setAsked(list => list.filter(other => other !== item));
				toast.add({title: errorText(cause, t("Could not send the command to the computer.")), type: "error"});
			}
		},
		[ws.slug]
	);
	const isAsked = (action: LiveCommand["action"], job: string) =>
		asked.some(item => item.action === action && item.job === job);

	return (
		<>
			{computers
				.filter(computer => !computer.live)
				.map(computer => (
					<p key={computer.id} className={app.muted}>
						{several
							? t("Update the Domovoi app on “{name}”: this version cannot show its work on the site.", {name: computer.name})
							: t("Update the Domovoi app on the computer: this version cannot show its work on the site.")}
					</p>
				))}
			{silent.map(id => (
				<p key={id} className={app.muted} role="status">
					{several ? t("The app on {nameOf} is not responding. The page will update by itself when the connection is back.", {nameOf: nameOf(id)}) : t("The app is not responding. The page will update by itself when the connection is back.")}
				</p>
			))}
			{told.length ? (
				<div className={styles.page}>
					<Running told={told} nameOf={several ? nameOf : null} send={send} isAsked={isAsked} />
					<div className={styles.load}>
						{told.map(({id, live}) => (
							<LoadWindow key={id} title={several ? nameOf(id) : t("Computer")} live={live} />
						))}
					</div>
					<Queue
						told={told}
						nameOf={several ? nameOf : null}
						maxRunsPerDay={automation?.maxRunsPerDay ?? null}
						send={send}
						isAsked={isAsked}
					/>
				</div>
			) : loading ? (
				<Skeleton className={styles.skeleton} />
			) : null}
		</>
	);
}

type Commands = {
	send: (computer: string, command: LiveCommand) => Promise<void>;
	isAsked: (action: LiveCommand["action"], job: string) => boolean;
	/** The name of a computer; nothing when there is only one. */
	nameOf: ((id: string) => string) | null;
};

/** An analysis has no number, only an id nobody reads. */
const jobName = (job: LiveJob) => (job.kind === "analysis" ? t("Analysis") : job.id);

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

function Running({told, nameOf, send, isAsked}: {told: Told[]} & Commands) {
	const {isOwner} = useWorkspace();
	const runs = told.flatMap(({id, live}) => live.running.map(run => ({computer: id, run})));
	return (
		<AtmosphereWindow
			title={t("Running")}
			titleAside={String(runs.length)}
			className={styles.running}
			footer={
				isOwner && runs.some(({run}) => run.wrapUp) ? (
					<p>
						{t("“Wrap up” interrupts the current step: the agent gets what it has started into working order, hands in the issue, and writes down what is left.")}
					</p>
				) : undefined
			}
		>
			{runs.length ? (
				<ul className={styles.list}>
					{runs.map(({computer, run}) => (
						<Run
							key={`${computer} ${run.id}`}
							run={run}
							where={nameOf?.(computer)}
							stopping={run.stopping || isAsked("stop", run.id)}
							wrapping={run.wrapUp === "asked" || isAsked("wrapUp", run.id)}
							send={command => send(computer, command)}
						/>
					))}
				</ul>
			) : (
				<p className={styles.empty}>{t("No agents are working right now.")}</p>
			)}
		</AtmosphereWindow>
	);
}

function Run({
	run,
	where,
	stopping,
	wrapping,
	send,
}: {
	run: LiveRun;
	/** The computer it goes on at, if there are several. */
	where?: string;
	stopping: boolean;
	wrapping: boolean;
	send: (command: LiveCommand) => Promise<void>;
}) {
	const {isOwner} = useWorkspace();
	return (
		<li {...working(true, `run ${run.id}`)} className={styles.item}>
			<JobHead job={run} details={`${where ? ` · ${where}` : ""} · ${formatDuration(run.seconds * 1000)}`}>
				{run.waits && !stopping ? <Badge variant="warning">{t("Waiting for a slot")}</Badge> : null}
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
						{wrapping ? t("Wrapping up") : t("Wrap up")}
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
								{stopping ? t("Stopping") : t("Stop")}
							</Button>
						}
						title={run.kind === "analysis" ? t("Stop the analysis?") : t("Stop {id}?", {id: run.id})}
						description={t("The agent and the programs it started will close at once. In about a minute an agent may take this work again. To prevent that, pause it or move the issue to another status.")}
						action={t("Stop")}
						onConfirm={() => void send({action: "stop", job: run.id})}
					/>
				) : null}
			</JobHead>
			{run.lines.length ? (
				// Reversed, it stays at its last line as new ones come.
				<div className={styles.log} tabIndex={0} role="region" aria-label={t("Log: {jobName}", {jobName: jobName(run)})}>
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
			<Progress locale={locale()} value={percent} aria-label={label} />
		</div>
	);
}

const shortages = {
	memory: (slots: number | null, most: number | null) => t("Slots: {slots} instead of {most}, because the memory is taken by other programs.", {slots, most}),
	cpu: (slots: number | null, most: number | null) => t("Slots: {slots} instead of {most}, because the CPU is loaded by other programs.", {slots, most}),
	gpu: (slots: number | null, most: number | null) => t("Slots: {slots} instead of {most}, because the GPU is loaded by other programs.", {slots, most}),
};

function LoadWindow({title, live: {load, heavy}}: {title: string; live: Live}) {
	const taken = takenSlots(heavy);
	const memory = t("{gigabytes} of {gigabytes2} GB", {gigabytes: formatGigabytes(load.memoryUsed), gigabytes2: formatGigabytes(load.memoryTotal)});
	return (
		<AtmosphereWindow title={title}>
			<div className={styles.meters}>
				<Meter label="CPU" percent={load.cpu} note={t("Cores: {cores}", {cores: load.cores})} />
				{load.gpu === null ? null : <Meter label="GPU" percent={load.gpu} note="" />}
				<Meter
					label={t("Memory")}
					percent={(load.memoryUsed / load.memoryTotal) * 100}
					note={load.swap ? t("{memory}, swap {gigabytes} GB", {memory, gigabytes: formatGigabytes(load.swap)}) : memory}
				/>
			</div>
			<div className={styles.heavy}>
				<div className={styles.heavyHead}>
					<h2>{t("Heavy programs")}</h2>
					<span className={styles.meta}>
						{t("Slots in use: {taken} of {slots}", {taken, slots: Math.max(heavy.slots, taken)})}
					</span>
				</div>
				{heavy.shortOf ? (
					<p className={app.muted}>
						{shortages[heavy.shortOf](heavy.slots, heavy.most)}
					</p>
				) : null}
				{heavy.lowMemory ? <p className={app.muted}>{t("The next program waits for free memory.")}</p> : null}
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
					<p className={app.muted}>{t("No game engines, Blender, or builds are running right now.")}</p>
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
				{item.slots && item.slots > 1 ? `${t("{n} slot|{n} slots", {n: item.slots})}, ` : ""}
				{waits ? t("waiting for a slot for {time}", {time}) : item.limit ? t("{time} of {duration}", {time, duration: formatDuration(item.limit * 60_000)}) : time}
			</span>
		</li>
	);
}

function Queue({told, nameOf, maxRunsPerDay, send, isAsked}: {told: Told[]; maxRunsPerDay: number | null} & Commands) {
	const {isOwner} = useWorkspace();
	const queue = sharedQueue(told);
	// The apps name only the first issues of a long queue, and most of the rest are the same for all.
	const hidden = Math.max(...told.map(({live}) => live.queueTotal - live.queue.length));
	const today = told
		.map(({id, live}) => `${nameOf ? `${nameOf(id)} ` : ""}${live.runsToday}${maxRunsPerDay === null ? "" : t(" of {maxRunsPerDay}", {maxRunsPerDay})}`)
		.join(", ");
	return (
		<AtmosphereWindow
			title={t("Queue")}
			titleAside={`${queue.length}${hidden ? "+" : ""}`}
			className={styles.queue}
			footer={
				<p>
					{t("{part}{part2}Runs today: {today}.{part3}", {part: nameOf
						? t("One queue for all computers: whichever has a free place takes the next issue it can do, and the issue leaves the queue. ")
						: "", part2: hidden ? t("Only the first issues are shown. ") : "", today, part3: isOwner && queue.length ? t(" “Start now” begins the work at once, even when paused or over the limits.") : ""})}
				</p>
			}
		>
			{queue.length ? (
				<ol className={styles.list}>
					{queue.map(item => {
						const {label, tone} = queueStates[item.state];
						return (
							<li key={item.id} className={styles.item}>
								<JobHead job={item}>
									<Badge variant={tone}>{label}</Badge>
									{isOwner && item.computers.length ? (
										<Start job={item} nameOf={nameOf} starting={isAsked("start", item.id)} send={send} />
									) : null}
								</JobHead>
							</li>
						);
					})}
				</ol>
			) : (
				<p className={styles.empty}>{t("The queue is empty.")}</p>
			)}
		</AtmosphereWindow>
	);
}

/** Starts the issue at once; if several computers can, the owner says which. */
function Start({
	job,
	nameOf,
	starting,
	send,
}: {job: SharedJob; starting: boolean} & Pick<Commands, "nameOf" | "send">) {
	const start = (computer: string) => void send(computer, {action: "start", job: job.id});
	const content = (
		<>
			<PlayIcon aria-hidden="true" strokeWidth={1.5} />
			{starting ? t("Starting") : t("Start now")}
		</>
	);
	const look = {
		variant: "outline",
		size: "sm",
		className: styles.action,
		disabled: starting,
		"aria-busy": starting || undefined,
	} as const;
	if (!nameOf || job.computers.length === 1)
		return (
			<Button {...look} onClick={() => start(job.computers[0])}>
				{content}
			</Button>
		);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button {...look} />}>{content}</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{job.computers.map(id => (
					<DropdownMenuItem key={id} onClick={() => start(id)}>
						{t("On {nameOf}", {nameOf: nameOf(id)})}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
