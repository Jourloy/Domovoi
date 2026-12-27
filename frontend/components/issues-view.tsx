"use client";

import {
	CheckCheckIcon,
	ChevronDownIcon,
	ChevronRightIcon,
	ChevronsDownUpIcon,
	ChevronsUpDownIcon,
	EyeOffIcon,
	ListChecksIcon,
	ListFilterIcon,
	PlusIcon,
	SearchIcon,
	SquareIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import {memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode} from "react";
import {Button} from "@jourloy/00/cast/button";
import {AtmosphereCast, atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {picked, sheet} from "@jourloy/00/cast/figures";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@jourloy/00/cast/context-menu";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@jourloy/00/cast/dropdown-menu";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type BatchFailure, type Issue, type IssueFilter, type IssueKind, type IssuePatch, type Status, type StatusType} from "@/lib/api";
import {articleStageNames} from "@/lib/articles";
import {dealStageNames} from "@/lib/deals";
import {ago, count, formatDay, listOrder, mergeStatuses, priorityNames, priorityOrder, sameStatus, statusesFor, today} from "@/lib/format";
import {bulkPatches, issueGroups, issueKind, issueNames, issuePage, openBlockers, scoreSummary, scoreTone, type BulkChange} from "@/lib/issues";
import {t} from "@/lib/language";
import {modelStageNames} from "@/lib/models";
import {stageNames} from "@/lib/videos";
import {Attachments} from "./attachments";
import {BulkMenuItems} from "./bulk-actions";
import {Confirm} from "./confirm";
import {announceIssuesChanged, deleteIssues, useCreateIssue, useIssuesChanged, type IssueDraftDefaults} from "./create-issue";
import {PriorityIcon, StatusMark, UserAvatar, WaitingIcon} from "./icons";
import {GoalSteps, IssueMark, LightMark} from "./issue-kind";
import {SkillIcon} from "./skill-icon";
import {IssueMenu} from "./issue-menu";
import {IssueView} from "./issue-view";
import {LabelMark, ProjectMark} from "./label";
import {useWorkspace} from "./workspace";
import styles from "./issues.module.css";

/** Issues of a status, `status` only with `everyStatus`; questions and open goals get their own groups. */
type Group = {key: string; name: string; type?: StatusType; mark?: Status; status?: Status; issues: Issue[]};
type Filters = {kind: IssueKind[]; assignee: string[]; priority: number[]; label: string[]; project: string[]};
const noFilters: Filters = {kind: [], assignee: [], priority: [], label: [], project: []};
const DRAG_TYPE = "application/x-domovoi-issue";
const icon = {"aria-hidden": true, size: 16, strokeWidth: 1.5} as const;

/** Saved filters of a page, or none when they were never saved or no longer read. */
function savedFilters(key: string | undefined): Filters {
	if (!key) return noFilters;
	try {
		const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Filters> | null;
		if (!saved || typeof saved !== "object") return noFilters;
		const list = <K extends keyof Filters>(name: K) => (Array.isArray(saved[name]) ? saved[name] : []) as Filters[K];
		return {kind: list("kind"), assignee: list("assignee"), priority: list("priority"), label: list("label"), project: list("project")};
	} catch {
		return noFilters;
	}
}

/** The answer to a change does not say whether the issue was seen: who moves it has seen it, other changes keep the mark. */
const changed = (before: Issue, after: Issue): Issue => ({...after, unseen: before.unseen && before.status.id === after.status.id});

const withoutMark = (issues: Issue[] | null, ids: string[]) =>
	issues?.map(issue => (ids.includes(issue.id) ? {...issue, unseen: false} : issue)) ?? null;

/**
 * Issues of the workspace, a project or a person: a list grouped by status, from the last status to the first, with search
 * and filters. With `everyStatus` the statuses without issues show too, all but the canceled ones.
 * Issues where an agent waits for an answer keep their status but stand first, in a group of their own.
 * Finished issues the viewer has not opened yet come next, in one more group, and stay in their status as well.
 * On a wide screen an issue opens beside the list; its link and a narrow screen open its own page.
 * A right click on a group opens its menu: the same change for all of its issues. Checkboxes in the rows choose
 * several issues, Shift adds the range within a group, and a bar under the list changes the chosen ones.
 */
export function IssuesView({
	filter,
	everyStatus = false,
	defaults,
	hide = [],
	storageKey,
	emptyTitle,
	emptyText,
}: {
	filter: IssueFilter;
	everyStatus?: boolean;
	defaults: IssueDraftDefaults;
	/** Filters that make no sense on this page: «my issues» has no assignee filter. A hidden project filter also hides the project in rows. */
	hide?: (keyof Filters)[];
	/** Where the chosen filters are kept between visits; without it they reset with the page. */
	storageKey?: string;
	emptyTitle: string;
	emptyText: string;
}) {
	const ws = useWorkspace();
	const create = useCreateIssue();
	const [query, setQuery] = useState("");
	const [q, setQ] = useState("");
	const [filters, setFilters] = useState<Filters>(() => savedFilters(storageKey));
	const [issues, setIssues] = useState<Issue[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(["completed", "canceled"]));
	const [opened, setOpened] = useState<string | null>(null);
	const [draggedId, setDraggedId] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	const [selected, setSelected] = useState<Set<string>>(() => new Set());
	const [removing, setRemoving] = useState<Issue[] | null>(null);
	const anchor = useRef<{group: string; id: string} | null>(null);

	useEffect(() => {
		const timer = window.setTimeout(() => setQ(query.trim()), 250);
		return () => window.clearTimeout(timer);
	}, [query]);

	const request = useMemo<IssueFilter>(
		() => ({
			...filter,
			q: q || undefined,
			assignee: filters.assignee.length ? filters.assignee : filter.assignee,
			priority: filters.priority.length ? filters.priority : undefined,
			label: filters.label.length ? filters.label : undefined,
			project: filters.project.length ? filters.project : filter.project,
		}),
		[filter, filters, q]
	);
	const requestKey = JSON.stringify(request);

	const load = useCallback(async () => {
		try {
			const next = await api.issues(ws.slug, JSON.parse(requestKey) as IssueFilter);
			setIssues(next);
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [ws.slug, requestKey]);

	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);
	useEffect(() => {
		const onFocus = () => void load();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [load]);

	const visible = useMemo(
		() => filters.kind.length ? issues?.filter(issue => filters.kind.includes(issueKind(issue))) : issues,
		[issues, filters.kind]
	);
	const groups = useMemo<Group[]>(() => {
		const {waiting, unseen, goals, regular: list} = issueGroups(visible ?? []);
		const first: Group[] = [];
		if (waiting.length) first.push({key: "waiting", name: t("Waiting for your answer"), issues: waiting});
		if (unseen.length) first.push({key: "unseen", name: t("Done, not seen"), issues: unseen});
		if (goals.length) first.push({key: "goals", name: t("Active goals"), issues: goals});
		const statuses = mergeStatuses([...ws.statuses, ...list.map(issue => issue.status)]);
		return [
			...first,
			...listOrder(statuses).map(status => ({
				key: status.id,
				name: status.name,
				type: status.type,
				mark: status,
				status: everyStatus ? status : undefined,
				issues: list.filter(issue => sameStatus(issue.status, status)),
			})),
		];
	}, [visible, ws, everyStatus]);

	const openIssue = useCallback(
		(issue: Issue | null) => {
			setOpened(issue?.identifier ?? null);
			// The opened issue tells the API itself; the mark goes away without waiting for it.
			if (issue?.unseen) setIssues(current => withoutMark(current, [issue.id]));
		},
		[]
	);

	const seeAll = async (list: Issue[]) => {
		const ids = list.map(issue => issue.id);
		setIssues(current => withoutMark(current, ids));
		try {
			await api.seeIssues(ws.slug, ids);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not mark the issues as seen.")), type: "error"});
			void load();
		}
	};

	const patch = useCallback(
		async (issue: Issue, change: IssuePatch) => {
			try {
				const {issue: updated} = await api.updateIssue(ws.slug, issue.identifier, change);
				setIssues(current => current?.map(item => (item.id === updated.id ? changed(item, updated) : item)) ?? current);
				announceIssuesChanged();
			} catch (cause) {
				toast.add({title: errorText(cause, t("Could not change the issue.")), type: "error"});
			}
		},
		[ws.slug]
	);

	const groupIds = useMemo(() => new Map(groups.map(group => [group.key, group.issues.map(issue => issue.id)])), [groups]);
	const check = useCallback(
		(group: string, id: string, on: boolean, range: boolean) => {
			const from = anchor.current?.group === group ? anchor.current.id : null;
			const shown = groupIds.get(group);
			const list = range && from && shown?.includes(from) ? shown : undefined;
			const [start, end] = list && from ? [list.indexOf(from), list.indexOf(id)].sort((a, b) => a - b) : [0, -1];
			const ids = list ? list.slice(start, end + 1) : [id];
			anchor.current = {group, id};
			setSelected(current => {
				const next = new Set(current);
				for (const item of ids) {
					if (on) next.add(item);
					else next.delete(item);
				}
				return next;
			});
		},
		[groupIds]
	);
	const choose = (list: Issue[], on: boolean) =>
		setSelected(current => {
			const next = new Set(current);
			for (const issue of list) {
				if (on) next.add(issue.id);
				else next.delete(issue.id);
			}
			return next;
		});
	const chosen = useMemo(() => issues?.filter(issue => selected.has(issue.id)) ?? [], [issues, selected]);
	const selecting = chosen.length > 0;

	useEffect(() => {
		if (!selecting) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			if ((event.target as HTMLElement | null)?.closest("input, textarea, [role='menu'], [role='dialog']")) return;
			setSelected(new Set());
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [selecting]);

	const bulk = async (list: Issue[], change: BulkChange) => {
		const {patches, locked} = bulkPatches(list, change);
		const note = locked ? t("Videos and 3D models change this on their own pages and were left as they are: {locked}.", {locked}) : undefined;
		if (!patches.length) {
			toast.add({title: locked ? t("These issues change on their own pages") : t("Nothing to change: the issues already have this value")});
			return;
		}
		let updated: Issue[];
		let failed: BatchFailure[];
		try {
			({issues: updated, failed} = await api.batchIssues(ws.slug, {
				update: patches.map(({issue, patch}) => ({identifier: issue.identifier, ...patch})),
			}));
		} catch (cause) {
			toast.add({title: t("Could not change {n} issue|Could not change {n} issues", {n: patches.length}), description: errorText(cause, t("Try again.")), type: "error"});
			return;
		}
		const byId = new Map(updated.map(issue => [issue.id, issue]));
		setIssues(current => current?.map(item => changed(item, byId.get(item.id) ?? item)) ?? current);
		if (updated.length) announceIssuesChanged();
		toast.add(
			failed.length
				? {
						title: t("Could not change {n} issue|Could not change {n} issues", {n: failed.length}),
						description: t("{identifier}: {message} Others changed: {length}.", {identifier: failed[0].identifier, message: failed[0].message, length: updated.length}),
						type: "error",
					}
				: {title: t("{n} issue changed|{n} issues changed", {n: updated.length}), description: note}
		);
	};

	const removeMany = async (list: Issue[]) => {
		let failures: BatchFailure[];
		try {
			failures = await deleteIssues(ws.slug, list.map(issue => issue.identifier));
		} catch (cause) {
			toast.add({title: t("Could not delete {n} issue|Could not delete {n} issues", {n: list.length}), description: errorText(cause, t("Try again.")), type: "error"});
			return;
		}
		choose(list, false);
		if (list.some(issue => issue.identifier === opened)) openIssue(null);
		toast.add(
			failures.length
				? {
						title: t("Could not delete {n} issue|Could not delete {n} issues", {n: failures.length}),
						description: t("{identifier}: {message} Others deleted: {length}.", {identifier: failures[0].identifier, message: failures[0].message, length: list.length - failures.length}),
						type: "error",
					}
				: {title: t("{n} issue deleted|{n} issues deleted", {n: list.length})}
		);
	};

	const changeFilters = (update: (current: Filters) => Filters) => {
		const next = update(filters);
		setFilters(next);
		if (!storageKey) return;
		try {
			localStorage.setItem(storageKey, JSON.stringify(next));
		} catch {
			// Private mode: the filters apply but are not remembered.
		}
	};

	const toggleGroup = (key: string) =>
		setCollapsed(current => {
			const next = new Set(current);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	const filtered = Boolean(q) || Object.values(filters).some(values => values.length > 0);
	const total = visible?.length ?? 0;
	/** An empty status of an agent stands on the page of all issues only while the agent takes issues somewhere. */
	const idle = (group: Group) => {
		const agentId = group.type && ws.status(group.key)?.agentId;
		return Boolean(agentId) && !ws.projects.some(project => project.agentIds?.includes(agentId as string));
	};
	const hidden = (group: Group) => !group.issues.length && (filtered || !everyStatus || group.type === "canceled" || idle(group));
	const dragged = draggedId ? issues?.find(issue => issue.id === draggedId) : undefined;
	const canGo = (issue: Issue, status: Status | undefined) =>
		!status || statusesFor([status], ws.projects.find(project => project.id === issue.project?.id)).length > 0;
	const finishDrag = () => {
		setDraggedId(null);
		setOver(null);
	};

	return (
		<section className={styles.view} aria-label={t("Issues")}>
			<div className={styles.toolbar}>
				<Button onClick={() => create(defaults)}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("New issue")}
				</Button>
				<div className={styles.search}>
					<SearchIcon aria-hidden="true" size={16} strokeWidth={1.5} className={styles.searchIcon} />
					<Input
						aria-label={t("Search by title or number")}
						placeholder={t("Search by title or number")}
						value={query}
						onChange={event => setQuery(event.target.value)}
						className={styles.searchInput}
					/>
				</div>
				<Button variant="outline" onClick={() => create({...defaults, kind: "goal"})}>
					<IssueMark kind="goal" />
					{t("New goal")}
				</Button>
				<FilterMenu filters={filters} setFilters={changeFilters} hide={hide} />
				{filtered ? (
					<Button
						variant="ghost"
						onClick={() => {
							changeFilters(() => noFilters);
							setQuery("");
						}}
					>
						<XIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Clear")}
					</Button>
				) : null}
				<p className={styles.summary} role="status">
					{issues === null ? t("Loading issues") : count(total, ["issue", "issues"])}
				</p>
			</div>

			{failed && issues === null ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("Could not load the issues")}</EmptyTitle>
						<EmptyDescription>{t("The service did not respond. Your issues are unchanged.")}</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => void load()}>{t("Try again")}</Button>
					</EmptyContent>
				</Empty>
			) : issues === null ? (
				<div className={styles.skeleton} aria-hidden="true">
					{[0, 1, 2, 3, 4].map(row => (
						<Skeleton key={row} className={styles.skeletonRow} />
					))}
				</div>
			) : total === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{filtered ? t("No results") : emptyTitle}</EmptyTitle>
						<EmptyDescription>{filtered ? t("Change the search or the filters.") : emptyText}</EmptyDescription>
					</EmptyHeader>
					{filtered ? null : (
						<EmptyContent>
							<Button onClick={() => create(defaults)}>{t("Create issue")}</Button>
						</EmptyContent>
					)}
				</Empty>
			) : (
				<div className={opened ? styles.split : undefined}>
					<div className={styles.list} onDragEnd={finishDrag}>
						{groups
							.filter(group => !hidden(group) || (dragged && canGo(dragged, ws.status(group.key))))
							.map(group => {
								const {type} = group;
								const target = type && dragged ? ws.status(group.key) : undefined;
								const canDrop = dragged && target && canGo(dragged, target) && !sameStatus(dragged.status, target);
								const closedKey = filtered ? `filtered-${group.key}` : type && collapsed.has(type) ? type : group.key;
								const open = !collapsed.has(closedKey);
								const headingId = `group-${group.key}`;
								const status = type ? ws.status(group.key) : undefined;
								const groupChosen = group.issues.filter(issue => selected.has(issue.id)).length;
								return (
									<section
										key={group.key}
										{...sheet}
										className={styles.group}
										aria-labelledby={headingId}
										data-revealed={hidden(group) || undefined}
										data-drop-target={(canDrop && over === group.key) || undefined}
										onDragOver={event => {
											if (!canDrop || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
											event.preventDefault();
											event.dataTransfer.dropEffect = "move";
											setOver(group.key);
										}}
										onDragLeave={event => {
											if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
											setOver(current => (current === group.key ? null : current));
										}}
										onDrop={event => {
											if (!canDrop || event.dataTransfer.getData(DRAG_TYPE) !== dragged.id) return;
											event.preventDefault();
											finishDrag();
											void patch(dragged, {statusId: target.id});
										}}
									>
										<ContextMenu>
										<ContextMenuTrigger render={<div {...picked(group.key === "waiting")} className={styles.groupHeader} />}>
											<button
												type="button"
												className={styles.groupToggle}
												aria-expanded={open}
												onClick={() => toggleGroup(closedKey)}
											>
												{open ? (
													<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
												) : (
													<ChevronRightIcon aria-hidden="true" size={16} strokeWidth={1.5} />
												)}
												{group.mark ? <StatusMark status={group.mark} statuses={ws.statuses} /> : group.key === "goals" ? <IssueMark kind="goal" /> : group.key === "unseen" ? <EyeOffIcon aria-hidden="true" size={16} strokeWidth={1.5} /> : <WaitingIcon />}
												<span id={headingId} className={styles.groupName}>
													{group.name}
												</span>
												<span className={styles.groupCount}>{group.issues.length}</span>
											</button>
											{group.status ? (
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={t("New issue in {name}", {name: group.name})}
													onClick={() => create({...defaults, statusId: group.status?.id})}
												>
													<PlusIcon aria-hidden="true" strokeWidth={1.5} />
												</Button>
											) : null}
											{group.key === "unseen" ? (
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={t("Mark all as seen")}
													title={t("Mark all as seen")}
													onClick={() => void seeAll(group.issues)}
												>
													<CheckCheckIcon aria-hidden="true" strokeWidth={1.5} />
												</Button>
											) : null}
										</ContextMenuTrigger>
										<ContextMenuContent aria-label={t("Actions for {name}", {name: group.name})}>
											{status ? (
												<ContextMenuItem onClick={() => create({...defaults, statusId: status.id})}>
													<PlusIcon {...icon} />
													{t("New issue")}
												</ContextMenuItem>
											) : null}
											{group.issues.length && groupChosen < group.issues.length ? (
												<ContextMenuItem onClick={() => choose(group.issues, true)}>
													<ListChecksIcon {...icon} />
													{t("Select all issues")}
												</ContextMenuItem>
											) : null}
											{groupChosen ? (
												<ContextMenuItem onClick={() => choose(group.issues, false)}>
													<SquareIcon {...icon} />
													{t("Clear selection")}
												</ContextMenuItem>
											) : null}
											<ContextMenuItem onClick={() => toggleGroup(closedKey)}>
												{open ? <ChevronsDownUpIcon {...icon} /> : <ChevronsUpDownIcon {...icon} />}
												{open ? t("Collapse") : t("Expand")}
											</ContextMenuItem>
											{group.issues.length ? (
												<>
													<ContextMenuSeparator />
													<BulkMenuItems
														issues={group.issues}
														statusId={status?.id}
														onChange={change => void bulk(group.issues, change)}
													/>
													<ContextMenuSeparator />
													<ContextMenuItem variant="destructive" onClick={() => setRemoving(group.issues)}>
														<Trash2Icon {...icon} />
														{t("Delete all issues")}
													</ContextMenuItem>
												</>
											) : null}
										</ContextMenuContent>
										</ContextMenu>
										{open ? (
											<ul className={styles.rows}>
												{group.issues.map(issue => (
													<IssueRow
														key={issue.id}
														issue={issue}
														group={group.key}
														onPatch={patch}
														onDragIssue={setDraggedId}
														showProject={!hide.includes("project")}
														selected={issue.identifier === opened}
														onOpen={openIssue}
														checked={selected.has(issue.id)}
														selecting={selecting}
														onCheck={check}
													/>
												))}
											</ul>
										) : null}
									</section>
								);
							})}
						{selecting ? (
							<AtmosphereCast className={styles.selection}>
							<div {...atmosphereCastProps("ink", {radius: 12})} className={styles.selectionBar} role="toolbar" aria-label={t("Selected issues")}>
								<span className={styles.selectionCount}>{t("{n} issue selected|{n} issues selected", {n: chosen.length})}</span>
								<DropdownMenu>
									<DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
										{t("Edit")}
										<ChevronDownIcon aria-hidden="true" strokeWidth={1.5} />
									</DropdownMenuTrigger>
									<DropdownMenuContent>
										<BulkMenuItems issues={chosen} onChange={change => void bulk(chosen, change)} />
									</DropdownMenuContent>
								</DropdownMenu>
								<Button variant="ghost" size="sm" onClick={() => setRemoving(chosen)}>
									<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
									{t("Delete")}
								</Button>
								<Button variant="ghost" size="icon-sm" aria-label={t("Clear selection")} title={t("Clear selection (Esc)")} onClick={() => setSelected(new Set())}>
									<XIcon aria-hidden="true" strokeWidth={1.5} />
								</Button>
							</div>
							</AtmosphereCast>
						) : null}
					</div>
					{opened ? (
						<section {...sheet} className={styles.detail}>
							{/* It scrolls by itself, so its figures need a cast of their own. The cast lies inside what scrolls: Safari hides the text of a cast that scrolls itself. */}
							<div className={styles.detailScroll}>
								<AtmosphereCast className={styles.detailCast}>
									<Attachments key={opened} identifier={opened}>
										<IssueView identifier={opened} onClose={() => openIssue(null)} />
									</Attachments>
								</AtmosphereCast>
							</div>
						</section>
					) : null}
				</div>
			)}
			<Confirm
				open={removing !== null}
				onOpenChange={next => (next ? null : setRemoving(null))}
				title={t("Delete {n} issue?|Delete {n} issues?", {n: removing?.length ?? 0})}
				description={t("The issues, their comments, files, and history will be gone for good. Sub-issues and goal steps will stay but lose their parent.")}
				action={t("Delete")}
				onConfirm={() => {
					if (removing) void removeMany(removing);
					setRemoving(null);
				}}
			/>
		</section>
	);
}

/** All the filters in one menu: a submenu each, the number of chosen values beside its name and the menu's. */
function FilterMenu({
	filters,
	setFilters,
	hide,
}: {
	filters: Filters;
	setFilters: (update: (current: Filters) => Filters) => void;
	hide: (keyof Filters)[];
}) {
	const ws = useWorkspace();
	const toggle = <K extends keyof Filters>(key: K, value: Filters[K][number], on: boolean) =>
		setFilters(current => {
			const list = current[key] as Filters[K][number][];
			const next = on ? [...list, value] : list.filter(item => item !== value);
			return {...current, [key]: next};
		});
	const selected = Object.values(filters).reduce((sum, values) => sum + values.length, 0);
	const sub = (label: string, chosen: number, children: ReactNode) => (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger>{chosen ? `${label} · ${chosen}` : label}</DropdownMenuSubTrigger>
			<DropdownMenuSubContent>{children}</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" />}>
				<ListFilterIcon aria-hidden="true" strokeWidth={1.5} />
				{selected ? t("Filter · {selected}", {selected}) : t("Filter")}
			</DropdownMenuTrigger>
			<DropdownMenuContent>
				{sub(
					t("Type"),
					filters.kind.length,
					(Object.keys(issueNames) as IssueKind[]).map(kind => (
						<DropdownMenuCheckboxItem
							key={kind}
							closeOnClick={false}
							checked={filters.kind.includes(kind)}
							onCheckedChange={on => toggle("kind", kind, on)}
						>
							<IssueMark kind={kind} />
							{issueNames[kind]}
						</DropdownMenuCheckboxItem>
					))
				)}
				{hide.includes("assignee")
					? null
					: sub(
							t("Assignee"),
							filters.assignee.length,
							<>
								<DropdownMenuCheckboxItem
									closeOnClick={false}
									checked={filters.assignee.includes("none")}
									onCheckedChange={on => toggle("assignee", "none", on)}
								>
									{t("No assignee")}
								</DropdownMenuCheckboxItem>
								<DropdownMenuSeparator />
								{ws.members.map(member => (
									<DropdownMenuCheckboxItem
										key={member.id}
										closeOnClick={false}
										checked={filters.assignee.includes(member.id)}
										onCheckedChange={on => toggle("assignee", member.id, on)}
									>
										<UserAvatar user={member} size="sm" />
										{member.name || t("No name")}
									</DropdownMenuCheckboxItem>
								))}
							</>
						)}
				{sub(
					t("Priority"),
					filters.priority.length,
					priorityOrder.map(priority => (
						<DropdownMenuCheckboxItem
							key={priority}
							closeOnClick={false}
							checked={filters.priority.includes(priority)}
							onCheckedChange={on => toggle("priority", priority, on)}
						>
							<PriorityIcon priority={priority} />
							{priorityNames[priority]}
						</DropdownMenuCheckboxItem>
					))
				)}
				{ws.labels.length
					? sub(
							t("Label"),
							filters.label.length,
							ws.labels.map(label => (
								<DropdownMenuCheckboxItem
									key={label.id}
									closeOnClick={false}
									checked={filters.label.includes(label.id)}
									onCheckedChange={on => toggle("label", label.id, on)}
								>
									<LabelMark {...label} />
									{label.name}
								</DropdownMenuCheckboxItem>
							))
						)
					: null}
				{hide.includes("project") || ws.projects.length === 0
					? null
					: sub(
							t("Project"),
							filters.project.length,
							<>
								<DropdownMenuCheckboxItem
									closeOnClick={false}
									checked={filters.project.includes("none")}
									onCheckedChange={on => toggle("project", "none", on)}
								>
									{t("No project")}
								</DropdownMenuCheckboxItem>
								<DropdownMenuSeparator />
								{ws.projects.map(project => (
									<DropdownMenuCheckboxItem
										key={project.id}
										closeOnClick={false}
										checked={filters.project.includes(project.id)}
										onCheckedChange={on => toggle("project", project.id, on)}
									>
										<LabelMark color={project.color} icon={project.icon} />
										{project.name}
									</DropdownMenuCheckboxItem>
								))}
							</>
						)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function Due({day}: {day: string}) {
	const late = day < today();
	return (
		<span className={late ? styles.dueLate : styles.due} title={late ? t("Past due") : t("Due date")}>
			{late ? t("Overdue · ") : ""}
			{formatDay(day)}
		</span>
	);
}

/** A plain click opens the issue beside the list on a wide screen; with a modifier key, or on a narrow screen, the link goes. */
function opensBeside(event: MouseEvent) {
	return (
		event.button === 0 &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.shiftKey &&
		!event.altKey &&
		window.matchMedia("(min-width: 1024px)").matches
	);
}

const IssueRow = memo(function IssueRow({
	issue,
	group,
	onPatch,
	onDragIssue,
	showProject,
	selected,
	onOpen,
	checked,
	selecting,
	onCheck,
}: {
	issue: Issue;
	/** The key of the group the row is in: an unseen issue has a row in two. */
	group: string;
	onPatch: (issue: Issue, change: IssuePatch) => void;
	onDragIssue: (id: string) => void;
	/** Off on a project page, where every issue is in that project. */
	showProject: boolean;
	selected: boolean;
	onOpen: (issue: Issue | null) => void;
	checked: boolean;
	/** Some issue of the list is chosen: every row shows its checkbox. */
	selecting: boolean;
	onCheck: (group: string, id: string, on: boolean, range: boolean) => void;
}) {
	const ws = useWorkspace();
	const page = issuePage(issue);
	const href = `/w/${ws.slug}/${page}/${issue.identifier}`;
	const movable = page === "issue";
	const kind = issueKind(issue);
	const stage = issue.video ? stageNames[issue.video.stage]
		: issue.deal ? dealStageNames[issue.deal.stage]
		: issue.model?.stage === "saved" && (kind === "asset" || kind === "set") ? t("Saved")
		: issue.model?.stage === "saved" && kind === "reference" ? t("Ready")
		: issue.model?.stage === "animating" ? t("Creating motion")
		: issue.model ? modelStageNames[issue.model.stage]
		: issue.article ? articleStageNames[issue.article.stage] : null;
	const summary = issue.scores?.length ? scoreSummary(issue.scores) : null;
	const blockers = openBlockers(issue);
	return (
		<IssueMenu
			issue={issue}
			onPatch={change => onPatch(issue, change)}
			onDeleted={selected ? () => onOpen(null) : undefined}
			render={
				<li
					{...picked(selected || checked, selected ? "opened" : undefined)}
					className={styles.row}
					data-kind={kind}
					aria-current={selected || undefined}
					data-checked={checked || undefined}
					data-selecting={selecting || undefined}
					draggable={movable}
					onDragStart={event => {
						if (!movable) return;
						event.dataTransfer.setData(DRAG_TYPE, issue.id);
						event.dataTransfer.effectAllowed = "move";
						onDragIssue(issue.id);
					}}
				/>
			}
		>
			<span className={styles.mark}>
				<span className={styles.markIcon}><IssueMark kind={kind} /></span>
				<Checkbox
					className={styles.check}
					checked={checked}
					aria-label={t("Select {identifier}", {identifier: issue.identifier})}
					onClick={event => onCheck(group, issue.id, !checked, event.shiftKey)}
				/>
			</span>
			<span className={styles.body}>
				<Link
					href={href}
					draggable={false}
					className={styles.title}
					onClick={event => {
						if (!movable || !opensBeside(event)) return;
						event.preventDefault();
						onOpen(issue);
					}}
				>
					{issue.title}
				</Link>
				<span className={styles.meta}>
					{kind !== "task" ? <span className={styles.kind}>{issueNames[kind]}</span> : null}
					{stage ? <span>{stage}</span> : null}
					{kind === "goal" || group === "unseen" ? <span>{issue.status.name}</span> : null}
					{summary ? (
						<span className={styles.score} data-tone={scoreTone(summary.lowest)}>
							{summary.passed ? t("{average} of 10 · Good result", {average: summary.average}) : t("{average} of 10 · Needs work", {average: summary.average})}
						</span>
					) : null}
					<span className={styles.identifier}>{issue.identifier}</span>
					{showProject && issue.project ? (
						<span className={styles.project}>
							<ProjectMark id={issue.project.id} /> {issue.project.name}
						</span>
					) : null}
					{blockers.length ? <span>{t("Waiting for {blockers}", {blockers: blockers.map(item => item.identifier).join(", ")})}</span> : null}
					{issue.light ? <LightMark /> : null}
					{issue.dueDate ? <Due day={issue.dueDate} /> : null}
				</span>
				{kind === "goal" ? <GoalSteps progress={issue.goalProgress} /> : null}
			</span>
			{issue.assignee ? <UserAvatar user={issue.assignee} size="sm" /> : issue.role ? <span className={styles.role} title={issue.role.name}><SkillIcon skill={issue.role.skill} size={16} /></span> : <span className={styles.nobody} title={t("No assignee")} />}
			<time className={styles.updated} dateTime={issue.updatedAt}>
				{ago(issue.updatedAt)}
			</time>
		</IssueMenu>
	);
});
