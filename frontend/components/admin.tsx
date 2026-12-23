"use client";

import Link from "next/link";
import {SearchIcon} from "lucide-react";
import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/ui/empty";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/ui/tabs";
import {api, type AdminOverview, type AdminPerson, type AdminWorkspace, type PersonRuns} from "@/lib/api";
import {PRODUCT_NAME, ago, count, formatDate} from "@/lib/format";
import {homePath} from "@/lib/routes";
import {formatDuration, formatTokens, periodStart, runKindNames, successShare, type Period} from "@/lib/runs";
import {ProductMark} from "./icons";
import {PageHeader} from "./page-header";
import {Failed, NoRuns, PeriodPicker, RunTable, RunTotals, RunsSkeleton, useLoaded} from "./run-stats";
import {useSession} from "./session";
import {ThemeMenu} from "./theme-menu";
import styles from "./app.module.css";
import own from "./admin.module.css";
import list from "./issues.module.css";

/** As many as the API gives at a time. */
const PAGE = 50;
/** Where a person is blocked or made an admin. */
const AUTH_CONSOLE = "https://auth.jourloy.com";

const number = new Intl.NumberFormat("en-US");

function Overview() {
	const [data, setData] = useState<AdminOverview | "failed" | null>(null);
	const load = useCallback(() => {
		api.adminOverview().then(
			({overview}) => setData(overview),
			() => setData("failed")
		);
	}, []);
	useEffect(load, [load]);

	if (data === null) return <Skeleton className={own.metricsSkeleton} />;
	if (data === "failed") {
		return (
			<p className={styles.muted}>
				Could not load the summary.{" "}
				<Button variant="link" size="sm" onClick={load}>
					Try again
				</Button>
			</p>
		);
	}
	const metrics = [
		{label: "People", value: data.people, note: `+${number.format(data.newPeople)} in 7 days`},
		{label: "Workspaces", value: data.workspaces, note: `+${number.format(data.newWorkspaces)} in 7 days`},
		{label: "Issues", value: data.issues, note: `+${number.format(data.newIssues)} in 7 days`},
		{
			label: "Agents",
			value: data.agents,
			note: `${count(data.onlineComputers, ["computer", "computers"])} online`,
		},
	];
	return (
		<dl className={own.metrics}>
			{metrics.map(({label, value, note}) => (
				<div key={label} className={own.metric}>
					<dt>{label}</dt>
					<dd className={own.value}>{number.format(value)}</dd>
					<dd className={own.note}>{note}</dd>
				</div>
			))}
		</dl>
	);
}

/** A table of the API's pages with a search. `load` has to stay the same between renders. */
function Directory<T>({
	label,
	search,
	load,
	head,
	row,
}: {
	label: string;
	search: string;
	load: (q: string, offset: number) => Promise<{items: T[]; total: number}>;
	head: ReactNode;
	row: (item: T) => ReactNode;
}) {
	const [query, setQuery] = useState("");
	const [request, setRequest] = useState({q: "", offset: 0});
	const [data, setData] = useState<{items: T[]; total: number} | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		const q = query.trim();
		const timer = window.setTimeout(() => setRequest(last => (last.q === q ? last : {q, offset: 0})), 250);
		return () => window.clearTimeout(timer);
	}, [query]);

	useEffect(() => {
		// An answer to an earlier request does not replace a later one.
		let current = true;
		load(request.q, request.offset).then(
			next => {
				if (!current) return;
				setData(next);
				setFailed(false);
			},
			() => {
				if (current) setFailed(true);
			}
		);
		return () => {
			current = false;
		};
	}, [load, request]);

	const {offset} = request;
	return (
		<div className={list.view}>
			<div className={list.search}>
				<SearchIcon aria-hidden="true" size={16} strokeWidth={1.5} className={list.searchIcon} />
				<Input
					aria-label={search}
					placeholder={search}
					value={query}
					maxLength={200}
					onChange={event => setQuery(event.target.value)}
					className={list.searchInput}
				/>
			</div>
			{failed ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>Could not load the list</EmptyTitle>
						<EmptyDescription>The server did not respond.</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => setRequest(last => ({...last}))}>Try again</Button>
					</EmptyContent>
				</Empty>
			) : data === null ? (
				<Skeleton className={own.tableSkeleton} />
			) : data.items.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>Nothing found</EmptyTitle>
					</EmptyHeader>
				</Empty>
			) : (
				<>
					<Table aria-label={label}>
						<TableHeader>
							<TableRow>{head}</TableRow>
						</TableHeader>
						<TableBody>{data.items.map(row)}</TableBody>
					</Table>
					<div className={own.pager}>
						<p className={list.summary} role="status">
							{number.format(offset + 1)}–{number.format(offset + data.items.length)} of {number.format(data.total)}
						</p>
						{data.total > PAGE ? (
							<>
								<Button
									variant="outline"
									disabled={offset === 0}
									onClick={() => setRequest(last => ({...last, offset: last.offset - PAGE}))}
								>
									Back
								</Button>
								<Button
									variant="outline"
									disabled={offset + PAGE >= data.total}
									onClick={() => setRequest(last => ({...last, offset: last.offset + PAGE}))}
								>
									Next
								</Button>
							</>
						) : null}
					</div>
				</>
			)}
		</div>
	);
}

const loadPeople = (q: string, offset: number) =>
	api.adminPeople(q, offset).then(({people, total}) => ({items: people, total}));
const loadWorkspaces = (q: string, offset: number) =>
	api.adminWorkspaces(q, offset).then(({workspaces, total}) => ({items: workspaces, total}));

function PersonRow({person}: {person: AdminPerson}) {
	const {me} = useSession();
	return (
		<TableRow>
			<TableCell className={own.name}>{person.name || <span className={own.quiet}>No name</span>}</TableCell>
			<TableCell className={own.wrap}>
				{person.workspaces.length === 0 ? (
					<span className={own.quiet}>None</span>
				) : (
					person.workspaces.map(item => `${item.name}${item.role === "owner" ? " (owner)" : ""}`).join(", ")
				)}
			</TableCell>
			<TableCell>{formatDate(person.createdAt)}</TableCell>
			<TableCell>
				{me.selfHosted ? (
					person.accountId
				) : (
					<a
						className={own.account}
						href={`${AUTH_CONSOLE}/users/${encodeURIComponent(person.accountId)}`}
						target="_blank"
						rel="noreferrer"
					>
						{person.accountId}
					</a>
				)}
			</TableCell>
		</TableRow>
	);
}

function WorkspaceRow({workspace}: {workspace: AdminWorkspace}) {
	return (
		<TableRow>
			<TableCell className={own.name}>
				{workspace.name}
				<span className={own.slug}>{workspace.slug}</span>
			</TableCell>
			<TableCell className={own.wrap}>{workspace.owners.map(name => name || "No name").join(", ")}</TableCell>
			<TableCell numeric>{number.format(workspace.people)}</TableCell>
			<TableCell numeric>{number.format(workspace.agents)}</TableCell>
			<TableCell numeric>{number.format(workspace.issues)}</TableCell>
			<TableCell>{workspace.activeAt ? ago(workspace.activeAt) : <span className={own.quiet}>No issues</span>}</TableCell>
			<TableCell>{formatDate(workspace.createdAt)}</TableCell>
		</TableRow>
	);
}

/** Servers that people run themselves and that reported in the last 30 days. */
function OwnServers() {
	const load = useCallback(() => api.adminServers(), []);
	const {data, retry} = useLoaded(load);
	if (data === null) return <RunsSkeleton />;
	if (data === "failed") return <Failed retry={retry} />;
	if (data.servers.length === 0) return <p className={styles.muted}>No self-hosted server has sent statistics in the last 30 days.</p>;
	return (
		<div className={styles.stack}>
			<h2 className={styles.h2}>Servers in the last 30 days</h2>
			<Table aria-label="Self-hosted servers in the last 30 days">
				<TableHeader>
					<TableRow>
						<TableHead>Installation</TableHead>
						<TableHead>Version</TableHead>
						<TableHead>First report</TableHead>
						<TableHead>Last report</TableHead>
						<TableHead numeric>People</TableHead>
						<TableHead numeric>Issues created</TableHead>
						<TableHead numeric>Issues closed</TableHead>
						<TableHead numeric>Runs</TableHead>
						<TableHead numeric>Tokens</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.servers.map(server => (
						<TableRow key={server.installation}>
							<TableCell className={own.name}>{server.installation.slice(0, 8)}</TableCell>
							<TableCell>{server.version}</TableCell>
							<TableCell>{formatDate(server.firstDay)}</TableCell>
							<TableCell>{formatDate(server.lastDay)}</TableCell>
							<TableCell numeric>{number.format(server.people)}</TableCell>
							<TableCell numeric>{number.format(server.issuesCreated)}</TableCell>
							<TableCell numeric>{number.format(server.issuesCompleted)}</TableCell>
							<TableCell numeric>{number.format(server.runs)}</TableCell>
							<TableCell numeric>{number.format(server.tokens)}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			<h2 className={styles.h2}>Models</h2>
			<Table aria-label="Models on self-hosted servers in the last 30 days">
				<TableHeader>
					<TableRow>
						<TableHead>Agent</TableHead>
						<TableHead>Model</TableHead>
						<TableHead numeric>Servers</TableHead>
						<TableHead numeric>Runs</TableHead>
						<TableHead numeric>Failed</TableHead>
						<TableHead numeric>Tokens</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.models.map(row => (
						<TableRow key={`${row.agent} ${row.model}`}>
							<TableCell>{row.agent}</TableCell>
							<TableCell>{row.model}</TableCell>
							<TableCell numeric>{number.format(row.servers)}</TableCell>
							<TableCell numeric>{number.format(row.runs)}</TableCell>
							<TableCell numeric>{number.format(row.failed)}</TableCell>
							<TableCell numeric>{number.format(row.tokens)}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

/** What the agents of one person did: by workspace, agent and kind of work, without projects and issues. */
function PersonStats({person, period}: {person: PersonRuns; period: Period}) {
	const load = useCallback(
		() => api.adminPersonRuns(person.id, periodStart(period)).then(({stats}) => stats),
		[person.id, period]
	);
	const {data, retry} = useLoaded(load);
	return (
		<section className={own.person} aria-labelledby="person-runs">
			<h2 id="person-runs" className={styles.h2}>
				{person.name || "No name"}
			</h2>
			{data === null ? (
				<RunsSkeleton />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : (
				<>
					<RunTotals total={data.total} />
					<RunTable title="By workspace" rows={data.workspaces} name={row => row.name} />
					<RunTable title="By agent" rows={data.agents} name={row => row.name} />
					<RunTable title="By type of work" rows={data.kinds} name={row => runKindNames[row.id ?? ""] ?? row.id} />
				</>
			)}
		</section>
	);
}

/** Whose agents ran, the most tokens first; a person's own runs are those made with keys they gave out. */
function Runs() {
	const {me} = useSession();
	const [period, setPeriod] = useState<Period>("week");
	const [chosen, setChosen] = useState<string | null>(null);
	const load = useCallback(() => api.adminRuns(periodStart(period)).then(({people}) => people), [period]);
	const {data, retry} = useLoaded(load);
	const person = Array.isArray(data) ? data.find(item => item.id === chosen) : undefined;
	return (
		<div className={list.view}>
			<PeriodPicker value={period} onChange={setPeriod} />
			{data === null ? (
				<RunsSkeleton />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : data.length === 0 ? (
				<NoRuns>Runs appear here once the desktop app sends them to the site.</NoRuns>
			) : (
				<>
					<Table aria-label="Agent runs by person">
						<TableHeader>
							<TableRow>
								<TableHead>Person</TableHead>
								<TableHead numeric>Runs</TableHead>
								<TableHead numeric>Tokens</TableHead>
								<TableHead numeric>Succeeded</TableHead>
								<TableHead numeric>Average</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.map(item => (
								<TableRow key={item.id} data-state={item.id === chosen ? "selected" : undefined}>
									<TableCell className={own.name}>
										<Button variant="link" size="sm" aria-pressed={item.id === chosen} onClick={() => setChosen(item.id)}>
											{item.name || "No name"}
										</Button>
										{item.id === me.user.id ? <span className={own.quiet}> · you</span> : null}
									</TableCell>
									<TableCell numeric>{number.format(item.runs)}</TableCell>
									<TableCell numeric title={number.format(item.tokens)}>
										{formatTokens(item.tokens)}
									</TableCell>
									<TableCell numeric>{successShare(item)}</TableCell>
									<TableCell numeric>{formatDuration(item.avgMs)}</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					{person ? (
						<PersonStats person={person} period={period} />
					) : (
						<p className={styles.muted}>Select a person to see their runs by workspace, agent and type of work.</p>
					)}
				</>
			)}
		</div>
	);
}

/** The API checks the role too: hiding the page only spares others an error. */
export function AdminPage() {
	const {me} = useSession();
	const home = homePath(me);
	if (!me.admin) {
		return (
			<main className={styles.center}>
				<Empty>
					<EmptyHeader>
						<EmptyTitle>Page not found</EmptyTitle>
						<EmptyDescription>Check the address or go back to your issues.</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button nativeButton={false} render={<Link href={home} />}>
							Go to issues
						</Button>
					</EmptyContent>
				</Empty>
			</main>
		);
	}
	return (
		<>
			<header className={styles.adminBar}>
				<span className={own.brand}>
					<ProductMark size={24} />
					{PRODUCT_NAME}
				</span>
				<div className={styles.headerActions}>
					<ThemeMenu render={<Button variant="outline" size="icon" />} />
					<Button variant="outline" nativeButton={false} render={<Link href={home} />}>
						Go to issues
					</Button>
				</div>
			</header>
			<main className={styles.content} data-a00-enter="none">
				<PageHeader
					title="Admin"
					description="People, workspaces and agent runs on this site. Issues, texts and projects of workspaces are not visible here."
				/>
				<Overview />
				<Tabs defaultValue="people" className={styles.tabs}>
					<TabsList variant="line">
						<TabsTrigger value="people">People</TabsTrigger>
						<TabsTrigger value="workspaces">Workspaces</TabsTrigger>
						<TabsTrigger value="runs">Agent statistics</TabsTrigger>
						{me.selfHosted ? null : <TabsTrigger value="servers">Self-hosted servers</TabsTrigger>}
					</TabsList>
					{me.selfHosted ? null : (
						<TabsContent value="servers">
							<OwnServers />
						</TabsContent>
					)}
					<TabsContent value="people">
						<Directory
							label="People"
							search="Search by name or account"
							load={loadPeople}
							head={
								<>
									<TableHead>Name</TableHead>
									<TableHead>Workspaces</TableHead>
									<TableHead>First sign-in</TableHead>
									<TableHead>{me.selfHosted ? "Email" : "Account ID"}</TableHead>
								</>
							}
							row={person => <PersonRow key={person.id} person={person} />}
						/>
					</TabsContent>
					<TabsContent value="workspaces">
						<Directory
							label="Workspaces"
							search="Search by name or address"
							load={loadWorkspaces}
							head={
								<>
									<TableHead>Workspace</TableHead>
									<TableHead>Owners</TableHead>
									<TableHead numeric>People</TableHead>
									<TableHead numeric>Agents</TableHead>
									<TableHead numeric>Issues</TableHead>
									<TableHead>Last issue update</TableHead>
									<TableHead>Created</TableHead>
								</>
							}
							row={workspace => <WorkspaceRow key={workspace.id} workspace={workspace} />}
						/>
					</TabsContent>
					<TabsContent value="runs">
						<Runs />
					</TabsContent>
				</Tabs>
			</main>
		</>
	);
}
