"use client";

import {CalendarClockIcon, ChevronDownIcon, GaugeIcon, PinIcon, PinOffIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useState} from "react";
import {CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis} from "recharts";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {sheet} from "@/components/cast/figures";
import {ChartContainer, ChartTooltip, ChartTooltipContent} from "@jourloy/00/ui/chart";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {
	api,
	errorText,
	type Commit,
	type MeasuredProject,
	type Measurement,
	type MeasurementMetric,
	type Project,
	type ProjectMeasurements,
} from "@/lib/api";
import {ago, formatDateTime, formatDay} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {
	changeText,
	chartScale,
	chartTicks,
	commitUrl,
	formatMeasured,
	formatNumber,
	isMeasured,
	issueAbout,
	linesOf,
	verdictNames,
	verdictTones,
} from "@/lib/measurements";
import {scheduleText} from "@/lib/recurrences";
import {Confirm} from "./confirm";
import {useCreateIssue, useIssuesChanged} from "./create-issue";
import {LabelMark} from "./label";
import {Markdown} from "./markdown";
import {PageHeader} from "./page-header";
import {PagedList} from "./paged-list";
import {Sparkline} from "./project-stats";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import issue from "./issue.module.css";
import stats from "./project-stats.module.css";
import styles from "./measurements.module.css";

/** Every measured project of the workspace with what its last measurement showed. */
export function MeasurementsPage() {
	const ws = useWorkspace();
	const create = useCreateIssue();
	const load = useCallback(
		() => api.measurements(ws.slug).then(({projects}) => ({items: projects, total: projects.length})),
		[ws.slug]
	);
	return (
		<>
			<PageHeader
				title={t("Measurements")}
				description={t("Speed, memory and size of your projects: what has changed since the last time.")}
				actions={
					<Button onClick={() => create({kind: "measurement"})}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("New measurement")}
					</Button>
				}
			/>
			<section aria-label={t("Projects with measurements")}>
				<PagedList
					load={load}
					empty={
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{t("No measurements yet")}</EmptyTitle>
								<EmptyDescription>
									{t("An agent will measure the metrics of a game, site or app. After the second measurement you will see what got better and what got worse. Measurements can repeat on a schedule.")}
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button onClick={() => create({kind: "measurement"})}>{t("Run the first measurement")}</Button>
							</EmptyContent>
						</Empty>
					}
				>
					{(projects: MeasuredProject[]) => (
						<ul {...sheet} className={styles.rows}>
							{projects.map(item => (
								<ProjectRow key={item.projectId} item={item} />
							))}
						</ul>
					)}
				</PagedList>
			</section>
		</>
	);
}

function ProjectRow({item: {projectId, count: total, last, schedule}}: {item: MeasuredProject}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId);
	if (!project) return null;
	return (
		<li className={styles.row}>
			<div className={styles.main}>
				<Link href={`/w/${ws.slug}/measurements/${projectId}`} className={styles.name}>
					<LabelMark color={project.color} icon={project.icon} place="menu" />
					{project.name}
				</Link>
				<span className={styles.quiet}>
					{last ? t("{n} measurement, last {ago}|{n} measurements, last {ago}", {n: total, ago: ago(last.createdAt)}) : t("No measurements yet")}
				</span>
			</div>
			<div className={styles.verdicts}>
				{last?.worse.length ? (
					<>
						<Badge variant="destructive">{t("Worse: {length}", {length: last.worse.length})}</Badge>
						<span className={styles.quiet}>{last.worse.map(name => t(name)).join("; ")}</span>
					</>
				) : null}
				{last?.better.length ? (
					<>
						<Badge variant="success">{t("Better: {length}", {length: last.better.length})}</Badge>
						<span className={styles.quiet}>{last.better.map(name => t(name)).join("; ")}</span>
					</>
				) : null}
				{last && !last.worse.length && !last.better.length ? (
					<span className={styles.quiet}>{total > 1 ? t("No changes") : t("Nothing to compare with yet")}</span>
				) : null}
				{last?.searching ? <span className={styles.quiet}>{t("The agent is looking for the commit")}</span> : null}
			</div>
			<span className={styles.quiet}>
				{!schedule ? t("No schedule") : schedule.paused ? t("Schedule paused") : scheduleText(schedule.schedule)}
			</span>
		</li>
	);
}

/** The measurements of one project: each metric over time, what changed and which commit did it. */
export function ProjectMeasurementsPage({id}: {id: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === id);
	const [data, setData] = useState<ProjectMeasurements | "loading" | "failed">("loading");
	const load = useCallback(async () => {
		try {
			setData(await api.projectMeasurements(ws.slug, id));
		} catch {
			// A failed refresh keeps what is shown.
			setData(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, id]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);

	if (!project) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{t("Project not found")}</EmptyTitle>
					<EmptyDescription>{t("It was deleted or archived, or the link is wrong.")}</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/measurements`} />}>
						{t("All measurements")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}
	const loaded = typeof data === "object" ? data : null;
	return (
		<>
			<title>{t("Measurements · {name} · Domovoi", {name: project.name})}</title>
			<nav className={issue.crumbs} aria-label={t("Path to the project's measurements")}>
				<Link href={`/w/${ws.slug}/measurements`}>{t("Measurements")}</Link>
				<span aria-hidden="true">/</span>
				<Link href={`/w/${ws.slug}/projects/${id}`}>{project.name}</Link>
			</nav>
			<PageHeader
				title={project.name}
				description={loaded ? <ScheduleLine data={loaded} /> : null}
				actions={loaded && isMeasured(project.type) ? <Actions project={project} data={loaded} /> : null}
			/>
			{data === "loading" ? (
				<div aria-busy="true" aria-label={t("Loading measurements")}>
					<Skeleton className={styles.skeleton} />
				</div>
			) : data === "failed" ? (
				<>
					<p className={app.muted}>{t("Could not load the measurements.")}</p>
					<Button variant="outline" className={stats.retry} onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</>
			) : !isMeasured(project.type) ? (
				<p className={app.muted}>
					{rich("Set the project type <a>in the project settings</a>: game, site or app. It decides what to measure.", {a: text => <Link href={`/w/${ws.slug}/projects/${id}`}>{text}</Link>})}
				</p>
			) : data.measurements.length ? (
				<Lines project={project} data={data} onChange={setData} />
			) : (
				<>
					<p className={app.muted}>
						{t("No measurements yet. An agent will write a script with a fixed scenario, save it in the project repository and measure:")}
					</p>
					<ul className={styles.list}>
						{data.metrics.map(metric => (
							<li key={metric.id}>{metric.name}</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

function ScheduleLine({data: {schedule}}: {data: ProjectMeasurements}) {
	if (!schedule) return t("No schedule");
	if (schedule.paused) return t("{scheduleText}, now paused", {scheduleText: scheduleText(schedule.schedule)});
	return t("{scheduleText} · next on {day} · the bot will write to you in Telegram if something gets worse", {scheduleText: scheduleText(schedule.schedule), day: formatDay(schedule.nextOn)});
}

function Actions({project, data: {schedule}}: {project: Project; data: ProjectMeasurements}) {
	const create = useCreateIssue();
	return (
		<>
			<Button
				variant="outline"
				onClick={() =>
					create(schedule ? {recurrence: schedule} : {projectId: project.id, kind: "measurement", repeat: "week"})
				}
			>
				<CalendarClockIcon aria-hidden="true" strokeWidth={1.5} />
				{schedule ? t("Schedule") : t("Turn on schedule")}
			</Button>
			<Button onClick={() => create({projectId: project.id, kind: "measurement"})}>
				<GaugeIcon aria-hidden="true" strokeWidth={1.5} />
				{t("Run measurement")}
			</Button>
		</>
	);
}

function Lines({
	project,
	data,
	onChange,
}: {
	project: Project;
	data: ProjectMeasurements;
	onChange: (data: ProjectMeasurements) => void;
}) {
	const id = useId();
	const lines = linesOf(data.measurements);
	const [chosen, setChosen] = useState<string | null>(null);
	const line = lines.find(item => item.id === chosen) ?? lines[0];
	const last = line.items[line.items.length - 1];
	const changed = (verdict: "worse" | "better") =>
		data.metrics.filter(metric => last.values[metric.id]?.before?.verdict === verdict);
	const [opened, setOpened] = useState<string | null>(null);
	const taken = data.metrics.filter(metric => line.items.some(item => item.values[metric.id]));
	const metric = taken.find(item => item.id === opened) ?? changed("worse")[0] ?? taken[0];
	const skipped = data.metrics.filter(item => last.skipped[item.id]);

	return (
		<>
			{lines.length > 1 ? (
				<Field className={styles.line}>
					<FieldLabel htmlFor={`${id}-line`}>{t("Series")}</FieldLabel>
					<NativeSelect id={`${id}-line`} value={line.id} onChange={event => setChosen(event.target.value)}>
						{lines.map(item => (
							<NativeSelectOption key={item.id} value={item.id}>
								{item.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
					<p className={app.muted}>{t("Numbers are compared only within a series: one scenario on one computer.")}</p>
				</Field>
			) : null}
			<section className={stats.stats} aria-labelledby={`${id}-last`}>
				<div className={stats.head}>
					<h2 id={`${id}-last`} className={app.h2}>
						{t("Last measurement")}
					</h2>
					<p className={stats.about}>
						<time dateTime={last.createdAt} title={formatDateTime(last.createdAt)}>
							{ago(last.createdAt)}
						</time>
						{" · "}
						<CommitLink project={project} commit={last.commit} />
						{last.finishedAt ? null : t(" · the agent is looking for the commit that made it worse")}
					</p>
				</div>
				<div className={stats.panel}>
					<div className={stats.metrics} role="group" aria-label={t("Metrics")}>
						{taken.map(item => {
							const now = last.values[item.id];
							const open = item.id === metric.id;
							const points = line.items.map(one => ({value: one.values[item.id]?.value ?? null}));
							return (
								<button
									key={item.id}
									type="button"
									className={stats.metric}
									aria-expanded={open}
									aria-controls={open ? `${id}-details` : undefined}
									onClick={() => setOpened(item.id)}
								>
									<span className={stats.note}>{item.name}</span>
									<span className={stats.numbers}>
										<span className={stats.value}>{now ? formatMeasured(item, now.value) : "—"}</span>
										{now?.before && now.before.verdict !== "same" ? (
											<Badge variant={verdictTones[now.before.verdict]}>
												{changeText(now.before.value, now.value)} {verdictNames[now.before.verdict]}
											</Badge>
										) : null}
									</span>
									<Sparkline
										values={points}
										scale={chartScale(points.flatMap(({value}) => (value === null ? [] : [value])))}
									/>
								</button>
							);
						})}
					</div>
					<div id={`${id}-details`} className={stats.details}>
						<MetricDetails project={project} metric={metric} items={line.items} baselineId={data.baselineId} />
					</div>
				</div>
				{skipped.length ? (
					<ul className={styles.list}>
						{skipped.map(item => (
							<li key={item.id}>
								{t("{name} — not measured: {skipped}", {name: item.name, skipped: last.skipped[item.id]})}
							</li>
						))}
					</ul>
				) : null}
			</section>
			<History project={project} data={data} items={line.items} onChange={onChange} />
			{data.method ? (
				<Collapsible>
					<CollapsibleTrigger className={stats.more}>
						<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
						{t("How the measurement works")}
					</CollapsibleTrigger>
					<CollapsibleContent>
						<Markdown text={data.method} />
					</CollapsibleContent>
				</Collapsible>
			) : null}
		</>
	);
}

export function CommitLink({project, commit}: {project: Project; commit: Commit}) {
	const url = commitUrl(project.repository, commit.sha);
	const short = <code>{commit.sha.slice(0, 7)}</code>;
	return (
		<>
			{url ? (
				<a href={url} target="_blank" rel="noopener noreferrer">
					{short}
				</a>
			) : (
				short
			)}{" "}
			{commit.subject}
		</>
	);
}

/** One metric over the measurements of a line, next to the time before and to the baseline. */
function MetricDetails({
	project,
	metric,
	items,
	baselineId,
}: {
	project: Project;
	metric: MeasurementMetric;
	items: Measurement[];
	baselineId: string | null;
}) {
	const create = useCreateIssue();
	const last = items[items.length - 1];
	const now = last.values[metric.id];
	const culprit = last.culprits.find(item => item.metric === metric.id);
	const base = items.find(item => item.id === baselineId)?.values[metric.id];
	const points = items.flatMap(item => {
		const taken = item.values[metric.id];
		return taken ? [{id: item.id, item, value: taken.value}] : [];
	});
	const ticks = chartTicks([...points.map(({value}) => value), ...(base ? [base.value] : [])]);
	const at = new Map(points.map(point => [point.id, point.item]));
	const label = t("{name} by measurement", {name: metric.name});
	const compared = [
		{name: t("Previous measurement"), against: now?.before},
		{name: t("Baseline measurement"), against: now?.baseline},
	];
	const worse = now?.before?.verdict === "worse" || now?.baseline?.verdict === "worse";

	return (
		<div className={styles.details}>
			<figure className={stats.figure}>
				<figcaption className={stats.caption}>
					{label}
					<span className={stats.note}>
						{" · "}
						{metric.better === "higher" ? t("higher is better") : t("lower is better")}
						{base && points.length > 1 ? t(" · dashed line: baseline") : null}
					</span>
				</figcaption>
				{points.length < 2 ? (
					<p className={app.muted}>{t("The chart appears after the second measurement.")}</p>
				) : (
					<ChartContainer config={{value: {label: metric.name, color: "var(--chart-1)"}}} className={stats.chart}>
						<LineChart accessibilityLayer aria-label={label} data={points} margin={{top: 16, right: 24, left: 0, bottom: 0}}>
							<CartesianGrid vertical={false} />
							<XAxis
								dataKey="id"
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								minTickGap={32}
								tickFormatter={(id: string) => formatDay(at.get(id)!.createdAt.slice(0, 10))}
							/>
							<YAxis
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								width={64}
								domain={[ticks[0], ticks[ticks.length - 1]]}
								ticks={ticks}
								tickFormatter={formatNumber}
							/>
							{base ? <ReferenceLine y={base.value} stroke="var(--a00-muted)" strokeDasharray="4 3" /> : null}
							<ChartTooltip
								content={
									<ChartTooltipContent
										hideIndicator
										labelFormatter={(id: unknown) => {
											const item = at.get(String(id));
											return item ? `${formatDateTime(item.createdAt)} · ${item.commit.sha.slice(0, 7)}` : "";
										}}
										formatter={(value: unknown) => formatMeasured(metric, Number(value))}
									/>
								}
							/>
							<Line
								dataKey="value"
								type="linear"
								stroke="var(--color-value)"
								strokeWidth={2}
								dot={{r: 4, fill: "var(--color-value)", stroke: "var(--a00-surface)", strokeWidth: 2}}
								isAnimationActive={false}
							/>
						</LineChart>
					</ChartContainer>
				)}
			</figure>
			{now && (now.before || now.baseline) ? (
				<ul className={styles.compared}>
					{compared.map(({name, against}) =>
						against ? (
							<li key={name}>
								<Badge variant={verdictTones[against.verdict]}>{verdictNames[against.verdict]}</Badge>
								<span>
									{name}: {formatMeasured(metric, against.value)} → {formatMeasured(metric, now.value)}
									{changeText(against.value, now.value) ? `, ${changeText(against.value, now.value)}` : null}
								</span>
							</li>
						) : null
					)}
				</ul>
			) : null}
			{culprit ? (
				<p className={styles.culprit}>
					{culprit.commit ? (
						<>
							{t("The likely cause is commit")}{" "}<CommitLink project={project} commit={culprit.commit} />
						</>
					) : (
						t("Commit not found: {note}", {note: culprit.note})
					)}
				</p>
			) : null}
			{worse ? (
				<Button variant="outline" className={stats.retry} onClick={() => create({projectId: project.id, ...issueAbout(metric, last)})}>
					{t("Create an issue to fix it")}
				</Button>
			) : null}
			<Collapsible>
				<CollapsibleTrigger className={stats.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					{t("All values")}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<div className={stats.values}>
						<Table aria-label={label}>
							<TableHeader>
								<TableRow>
									<TableHead>{t("Measurement")}</TableHead>
									<TableHead numeric>{t("Median")}</TableHead>
									<TableHead numeric>{t("Range")}</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{items.toReversed().map(item => {
									const taken = item.values[metric.id];
									return (
										<TableRow key={item.id}>
											<TableCell>{formatDateTime(item.createdAt)}</TableCell>
											<TableCell numeric>{taken ? formatMeasured(metric, taken.value) : t("Not measured")}</TableCell>
											<TableCell numeric>{taken ? `${formatNumber(taken.low)}–${formatNumber(taken.high)}` : "—"}</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</div>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

function History({
	project,
	data,
	items,
	onChange,
}: {
	project: Project;
	data: ProjectMeasurements;
	items: Measurement[];
	onChange: (data: ProjectMeasurements) => void;
}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const run = async (work: Promise<ProjectMeasurements>, failure: string) => {
		setBusy(true);
		try {
			onChange(await work);
		} catch (cause) {
			toast.add({title: errorText(cause, failure), type: "error"});
		} finally {
			setBusy(false);
		}
	};
	const changed = (item: Measurement, verdict: "worse" | "better") =>
		Object.values(item.values).filter(value => value.before?.verdict === verdict).length;

	return (
		<section className={stats.stats} aria-labelledby="measurement-history">
			<h2 id="measurement-history" className={app.h2}>
				{t("History")}
			</h2>
			<p className={app.muted}>
				{t("Each measurement is compared with the previous one and with the baseline. Set as the baseline the one you want to count changes from, for example the last release.")}
			</p>
			<ul {...sheet} className={styles.rows}>
				{items.toReversed().map(item => {
					const pinned = item.id === data.baselineId;
					const [worse, better] = [changed(item, "worse"), changed(item, "better")];
					const when = formatDateTime(item.createdAt);
					return (
						<li key={item.id} className={styles.row}>
							<div className={styles.main}>
								<span className={styles.when}>
									{when}
									{pinned ? <Badge variant="outline">{t("Baseline")}</Badge> : null}
								</span>
								<span className={styles.quiet}>
									<CommitLink project={project} commit={item.commit} />
								</span>
								{item.scenarioNote ? <span className={styles.quiet}>{t("New scenario: {scenarioNote}", {scenarioNote: item.scenarioNote})}</span> : null}
							</div>
							<div className={styles.verdicts}>
								{worse ? <Badge variant="destructive">{t("Worse: {worse}", {worse})}</Badge> : null}
								{better ? <Badge variant="success">{t("Better: {better}", {better})}</Badge> : null}
								{worse || better ? null : (
									<span className={styles.quiet}>{item === items[0] ? t("First in the series") : t("No changes")}</span>
								)}
							</div>
							<span className={styles.quiet}>
								{item.agent}
								{item.issue ? (
									<>
										{" · "}
										<Link href={`/w/${ws.slug}/issue/${item.issue}`}>{item.issue}</Link>
									</>
								) : null}
							</span>
							<div className={styles.actions}>
								<Button
									variant="ghost"
									size="icon"
									disabled={busy}
									aria-label={pinned ? t("Do not use measurement {when} as the baseline", {when}) : t("Set measurement {when} as the baseline", {when})}
									title={pinned ? t("Do not use as the baseline") : t("Set as the baseline")}
									onClick={() =>
										void run(api.setBaseline(ws.slug, project.id, pinned ? null : item.id), t("Could not change the baseline."))
									}
								>
									{pinned ? <PinOffIcon aria-hidden="true" strokeWidth={1.5} /> : <PinIcon aria-hidden="true" strokeWidth={1.5} />}
								</Button>
								{item.finishedAt ? (
									<Confirm
										trigger={
											<Button variant="ghost" size="icon" disabled={busy} aria-label={t("Delete measurement {when}", {when})} title={t("Delete measurement")}>
												<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
											</Button>
										}
										title={t("Delete measurement {when}?", {when})}
										description={t("Its numbers will disappear from the charts, and the next measurement will be compared with an earlier one. This cannot be undone.")}
										action={t("Delete measurement")}
										onConfirm={() => void run(api.deleteMeasurement(ws.slug, project.id, item.id), t("Could not delete the measurement."))}
									/>
								) : null}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
