"use client";

import {SearchIcon} from "lucide-react";
import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/cast/table";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/cast/tabs";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {sheet} from "@/components/cast/figures";
import {Link} from "@/components/navigation";
import {api, type AdminOverview, type AdminPerson, type AdminWorkspace, type PersonRuns} from "@/lib/api";
import {ago, formatDate} from "@/lib/format";
import {perLanguage, rich, t} from "@/lib/language";
import {homePath} from "@/lib/routes";
import {formatDuration, formatTokens, periodStart, runKindNames, successShare, type Period} from "@/lib/runs";
import {ProductMark} from "./icons";
import {LanguageMenu} from "./language-menu";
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

const number = perLanguage(locale => new Intl.NumberFormat(locale));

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
				{rich("Could not load the summary. <button>Try again</button>", {button: text => <Button variant="link" size="sm" onClick={load}>{text}</Button>})}
			</p>
		);
	}
	const metrics = [
		{label: t("People"), value: data.people, note: t("+{value} in 7 days", {value: number().format(data.newPeople)})},
		{label: t("Workspaces"), value: data.workspaces, note: t("+{value} in 7 days", {value: number().format(data.newWorkspaces)})},
		{label: t("Issues"), value: data.issues, note: t("+{value} in 7 days", {value: number().format(data.newIssues)})},
		{
			label: t("Agents"),
			value: data.agents,
			note: t("{n} computer online|{n} computers online", {n: data.onlineComputers}),
		},
	];
	return (
		<dl {...sheet} className={own.metrics}>
			{metrics.map(({label, value, note}) => (
				<div key={label} className={own.metric}>
					<dt>{label}</dt>
					<dd className={own.value}>{number().format(value)}</dd>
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
						<EmptyTitle>{t("Could not load the list")}</EmptyTitle>
						<EmptyDescription>{t("The server did not respond.")}</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => setRequest(last => ({...last}))}>{t("Try again")}</Button>
					</EmptyContent>
				</Empty>
			) : data === null ? (
				<Skeleton className={own.tableSkeleton} />
			) : data.items.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("Nothing found")}</EmptyTitle>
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
							{t("{value}–{value2} of {value3}", {value: number().format(offset + 1), value2: number().format(offset + data.items.length), value3: number().format(data.total)})}
						</p>
						{data.total > PAGE ? (
							<>
								<Button
									variant="outline"
									disabled={offset === 0}
									onClick={() => setRequest(last => ({...last, offset: last.offset - PAGE}))}
								>
									{t("Back")}
								</Button>
								<Button
									variant="outline"
									disabled={offset + PAGE >= data.total}
									onClick={() => setRequest(last => ({...last, offset: last.offset + PAGE}))}
								>
									{t("Next")}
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
			<TableCell className={own.name}>{person.name || <span className={own.quiet}>{t("No name")}</span>}</TableCell>
			<TableCell className={own.wrap}>
				{person.workspaces.length === 0 ? (
					<span className={own.quiet}>{t("None")}</span>
				) : (
					person.workspaces.map(item => `${item.name}${item.role === "owner" ? t(" (owner)") : ""}`).join(", ")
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
			<TableCell className={own.wrap}>{workspace.owners.map(name => name || t("No name")).join(", ")}</TableCell>
			<TableCell numeric>{number().format(workspace.people)}</TableCell>
			<TableCell numeric>{number().format(workspace.agents)}</TableCell>
			<TableCell numeric>{number().format(workspace.issues)}</TableCell>
			<TableCell>{workspace.activeAt ? ago(workspace.activeAt) : <span className={own.quiet}>{t("No issues")}</span>}</TableCell>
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
	if (data.servers.length === 0) return <p className={styles.muted}>{t("No self-hosted server has sent statistics in the last 30 days.")}</p>;
	return (
		<div className={styles.stack}>
			<h2 className={styles.h2}>{t("Servers in the last 30 days")}</h2>
			<Table aria-label={t("Self-hosted servers in the last 30 days")}>
				<TableHeader>
					<TableRow>
						<TableHead>{t("Installation")}</TableHead>
						<TableHead>{t("Version")}</TableHead>
						<TableHead>{t("First report")}</TableHead>
						<TableHead>{t("Last report")}</TableHead>
						<TableHead numeric>{t("People")}</TableHead>
						<TableHead numeric>{t("Issues created")}</TableHead>
						<TableHead numeric>{t("Issues closed")}</TableHead>
						<TableHead numeric>{t("Runs")}</TableHead>
						<TableHead numeric>{t("Tokens")}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.servers.map(server => (
						<TableRow key={server.installation}>
							<TableCell className={own.name}>{server.installation.slice(0, 8)}</TableCell>
							<TableCell>{server.version}</TableCell>
							<TableCell>{formatDate(server.firstDay)}</TableCell>
							<TableCell>{formatDate(server.lastDay)}</TableCell>
							<TableCell numeric>{number().format(server.people)}</TableCell>
							<TableCell numeric>{number().format(server.issuesCreated)}</TableCell>
							<TableCell numeric>{number().format(server.issuesCompleted)}</TableCell>
							<TableCell numeric>{number().format(server.runs)}</TableCell>
							<TableCell numeric>{number().format(server.tokens)}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			<h2 className={styles.h2}>{t("Models")}</h2>
			<Table aria-label={t("Models on self-hosted servers in the last 30 days")}>
				<TableHeader>
					<TableRow>
						<TableHead>{t("Agent")}</TableHead>
						<TableHead>{t("Model")}</TableHead>
						<TableHead numeric>{t("Servers")}</TableHead>
						<TableHead numeric>{t("Runs")}</TableHead>
						<TableHead numeric>{t("Failed")}</TableHead>
						<TableHead numeric>{t("Tokens")}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.models.map(row => (
						<TableRow key={`${row.agent} ${row.model}`}>
							<TableCell>{row.agent}</TableCell>
							<TableCell>{row.model}</TableCell>
							<TableCell numeric>{number().format(row.servers)}</TableCell>
							<TableCell numeric>{number().format(row.runs)}</TableCell>
							<TableCell numeric>{number().format(row.failed)}</TableCell>
							<TableCell numeric>{number().format(row.tokens)}</TableCell>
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
				{person.name || t("No name")}
			</h2>
			{data === null ? (
				<RunsSkeleton />
			) : data === "failed" ? (
				<Failed retry={retry} />
			) : (
				<>
					<RunTotals total={data.total} />
					<RunTable title={t("By workspace")} rows={data.workspaces} name={row => row.name} />
					<RunTable title={t("By agent")} rows={data.agents} name={row => row.name} />
					<RunTable title={t("By type of work")} rows={data.kinds} name={row => runKindNames[row.id ?? ""] ?? row.id} />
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
				<NoRuns>{t("Runs appear here once the desktop app sends them to the site.")}</NoRuns>
			) : (
				<>
					<Table aria-label={t("Agent runs by person")}>
						<TableHeader>
							<TableRow>
								<TableHead>{t("Person")}</TableHead>
								<TableHead numeric>{t("Runs")}</TableHead>
								<TableHead numeric>{t("Tokens")}</TableHead>
								<TableHead numeric>{t("Succeeded")}</TableHead>
								<TableHead numeric>{t("Average")}</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.map(item => (
								<TableRow key={item.id} data-state={item.id === chosen ? "selected" : undefined}>
									<TableCell className={own.name}>
										<Button variant="link" size="sm" aria-pressed={item.id === chosen} onClick={() => setChosen(item.id)}>
											{item.name || t("No name")}
										</Button>
										{item.id === me.user.id ? <span className={own.quiet}> {t("· you")}</span> : null}
									</TableCell>
									<TableCell numeric>{number().format(item.runs)}</TableCell>
									<TableCell numeric title={number().format(item.tokens)}>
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
						<p className={styles.muted}>{t("Select a person to see their runs by workspace, agent and type of work.")}</p>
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
						<EmptyTitle>{t("Page not found")}</EmptyTitle>
						<EmptyDescription>{t("Check the address or go back to your issues.")}</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button nativeButton={false} render={<Link href={home} />}>
							{t("Go to issues")}
						</Button>
					</EmptyContent>
				</Empty>
			</main>
		);
	}
	return (
		<AtmosphereCast>
			<header className={styles.adminBar}>
				<span className={own.brand}>
					<ProductMark size={24} />
					Domovoi
				</span>
				<div className={styles.headerActions}>
					<LanguageMenu render={<Button variant="outline" size="icon" />} />
					<ThemeMenu render={<Button variant="outline" size="icon" />} />
					<Button variant="outline" nativeButton={false} render={<Link href={home} />}>
						{t("Go to issues")}
					</Button>
				</div>
			</header>
			<main className={styles.content} data-a00-enter="none">
				<PageHeader
					title={t("Admin")}
					description={t("People, workspaces and agent runs on this site. Issues, texts and projects of workspaces are not visible here.")}
				/>
				<Overview />
				<Tabs defaultValue="people" className={styles.tabs}>
					<TabsList variant="line">
						<TabsTrigger value="people">{t("People")}</TabsTrigger>
						<TabsTrigger value="workspaces">{t("Workspaces")}</TabsTrigger>
						<TabsTrigger value="runs">{t("Agent statistics")}</TabsTrigger>
						{me.selfHosted ? null : <TabsTrigger value="servers">{t("Self-hosted servers")}</TabsTrigger>}
					</TabsList>
					{me.selfHosted ? null : (
						<TabsContent value="servers">
							<OwnServers />
						</TabsContent>
					)}
					<TabsContent value="people">
						<Directory
							label={t("People")}
							search={t("Search by name or account")}
							load={loadPeople}
							head={
								<>
									<TableHead>{t("Name")}</TableHead>
									<TableHead>{t("Workspaces")}</TableHead>
									<TableHead>{t("First sign-in")}</TableHead>
									<TableHead>{me.selfHosted ? t("Email") : t("Account ID")}</TableHead>
								</>
							}
							row={person => <PersonRow key={person.id} person={person} />}
						/>
					</TabsContent>
					<TabsContent value="workspaces">
						<Directory
							label={t("Workspaces")}
							search={t("Search by name or address")}
							load={loadWorkspaces}
							head={
								<>
									<TableHead>{t("Workspace")}</TableHead>
									<TableHead>{t("Owners")}</TableHead>
									<TableHead numeric>{t("People")}</TableHead>
									<TableHead numeric>{t("Agents")}</TableHead>
									<TableHead numeric>{t("Issues")}</TableHead>
									<TableHead>{t("Last issue update")}</TableHead>
									<TableHead>{t("Created")}</TableHead>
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
		</AtmosphereCast>
	);
}
