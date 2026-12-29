"use client";

import {
	CircleDashedIcon,
	DownloadIcon,
	ExternalLinkIcon,
	FolderIcon,
	HashIcon,
	LinkIcon,
	ListPlusIcon,
	PauseIcon,
	SignalIcon,
	TagIcon,
	Trash2Icon,
	UserIcon,
} from "lucide-react";
import {useState, type ReactElement, type ReactNode, type SyntheticEvent} from "react";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
	ContextMenuTrigger,
} from "@jourloy/00/cast/context-menu";
import {DropdownMenuCheckboxItem, DropdownMenuLinkItem} from "@jourloy/00/cast/dropdown-menu";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Issue, type IssuePatch} from "@/lib/api";
import {statusesFor} from "@/lib/format";
import {issueMarkdown} from "@/lib/issue-markdown";
import {issuePage} from "@/lib/issues";
import {t} from "@/lib/language";
import {PauseDialog} from "./agent-pauses";
import {Confirm} from "./confirm";
import {deleteIssue, useCreateIssue} from "./create-issue";
import {LabelMark} from "./label";
import {AssigneeOptions, PriorityOptions, ProjectOptions, StatusOptions} from "./pickers";
import {useWorkspace} from "./workspace";

const icon = {"aria-hidden": true, size: 16, strokeWidth: 1.5} as const;

/** The pickers of a row open outside of it, but React still passes their events up to the row. */
function onlyInside(event: SyntheticEvent & {preventBaseUIHandler: () => void}) {
	if (!event.currentTarget.contains(event.target as Node)) event.preventBaseUIHandler();
}

async function copy(text: string, done: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: done});
	} catch {
		toast.add({title: t("The browser did not allow copying the text."), type: "error"});
	}
}

/** Saves an issue with its comments as a Markdown file. */
export async function downloadIssue(slug: string, identifier: string) {
	try {
		const [loaded, {comments}] = await Promise.all([api.issue(slug, identifier), api.comments(slug, identifier)]);
		const text = issueMarkdown({...loaded, comments, url: `${window.location.origin}/w/${slug}/issue/${identifier}`});
		const link = document.createElement("a");
		link.href = URL.createObjectURL(new Blob([text], {type: "text/markdown;charset=utf-8"}));
		link.download = `${identifier}.md`;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	} catch (cause) {
		toast.add({title: errorText(cause, t("Could not load the issue")), type: "error"});
	}
}

/**
 * A row or a card of an issue with its own menu on a right click or a long press.
 * Parts of a dropdown menu work here as well: both menus are the same one underneath.
 */
export function IssueMenu({
	issue,
	onPatch,
	onDeleted,
	render,
	children,
}: {
	issue: Issue;
	onPatch: (change: IssuePatch) => void;
	onDeleted?: () => void;
	/** The element of the row or the card. */
	render: ReactElement;
	children: ReactNode;
}) {
	const ws = useWorkspace();
	const create = useCreateIssue();
	const [deleting, setDeleting] = useState(false);
	const [pausing, setPausing] = useState(false);
	const page = issuePage(issue);
	const href = `/w/${ws.slug}/${page}/${issue.identifier}`;
	const staged = page !== "issue";
	const labelIds = issue.labels.map(label => label.id);

	return (
		<>
			<ContextMenu>
				<ContextMenuTrigger render={render} onContextMenu={onlyInside} onTouchStart={onlyInside}>
					{children}
				</ContextMenuTrigger>
				<ContextMenuContent aria-label={t("Actions for issue {identifier}", {identifier: issue.identifier})}>
					<DropdownMenuLinkItem closeOnClick render={<Link href={href} target="_blank" />}>
						<ExternalLinkIcon {...icon} />
						{t("Open in a new tab")}
					</DropdownMenuLinkItem>
					<ContextMenuItem onClick={() => void copy(`${window.location.origin}${href}`, t("Link copied"))}>
						<LinkIcon {...icon} />
						{t("Copy link")}
					</ContextMenuItem>
					<ContextMenuItem onClick={() => void copy(issue.identifier, t("{identifier} copied", {identifier: issue.identifier}))}>
						<HashIcon {...icon} />
						{t("Copy issue number")}
					</ContextMenuItem>
					{/* What a video, a model, an article or a deal consists of is not in the issue itself. */}
					{staged ? null : (
						<ContextMenuItem onClick={() => void downloadIssue(ws.slug, issue.identifier)}>
							<DownloadIcon {...icon} />
							{t("Download Markdown")}
						</ContextMenuItem>
					)}
					<ContextMenuSeparator />
					{staged ? null : (
						<ContextMenuSub>
							<ContextMenuSubTrigger>
								<CircleDashedIcon {...icon} />
								{t("Status")}
							</ContextMenuSubTrigger>
							<ContextMenuSubContent>
								<StatusOptions
									statuses={statusesFor(ws.statuses, ws.projects.find(item => item.id === issue.project?.id), issue.status.id)}
									value={issue.status}
									onChange={status => onPatch({statusId: status.id})}
								/>
							</ContextMenuSubContent>
						</ContextMenuSub>
					)}
					<ContextMenuSub>
						<ContextMenuSubTrigger>
							<SignalIcon {...icon} />
							{t("Priority")}
						</ContextMenuSubTrigger>
						<ContextMenuSubContent>
							<PriorityOptions value={issue.priority} onChange={priority => onPatch({priority})} />
						</ContextMenuSubContent>
					</ContextMenuSub>
					{staged ? null : (
						<ContextMenuSub>
							<ContextMenuSubTrigger>
								<UserIcon {...icon} />
								{t("Assignee")}
							</ContextMenuSubTrigger>
							<ContextMenuSubContent>
								<AssigneeOptions
									members={ws.members}
									value={issue.assignee}
									onChange={assigneeId => onPatch({assigneeId})}
								/>
							</ContextMenuSubContent>
						</ContextMenuSub>
					)}
					{ws.labels.length ? (
						<ContextMenuSub>
							<ContextMenuSubTrigger>
								<TagIcon {...icon} />
								{t("Labels")}
							</ContextMenuSubTrigger>
							<ContextMenuSubContent>
								{ws.labels.map(label => (
									<DropdownMenuCheckboxItem
										closeOnClick
										key={label.id}
										checked={labelIds.includes(label.id)}
										onCheckedChange={on =>
											onPatch({labelIds: on ? [...labelIds, label.id] : labelIds.filter(id => id !== label.id)})
										}
									>
										<LabelMark {...label} />
										{label.name}
									</DropdownMenuCheckboxItem>
								))}
							</ContextMenuSubContent>
						</ContextMenuSub>
					) : null}
					{!staged && ws.projects.length ? (
						<ContextMenuSub>
							<ContextMenuSubTrigger>
								<FolderIcon {...icon} />
								{t("Project")}
							</ContextMenuSubTrigger>
							<ContextMenuSubContent>
								<ProjectOptions
									projects={ws.projects}
									value={issue.project}
									onChange={projectId => onPatch({projectId})}
								/>
							</ContextMenuSubContent>
						</ContextMenuSub>
					) : null}
					<ContextMenuSeparator />
					<ContextMenuItem
						onClick={() =>
							create({
								projectId: issue.project?.id ?? null,
								parent: {id: issue.id, identifier: issue.identifier},
							})
						}
					>
						<ListPlusIcon {...icon} />
						{issue.kind === "goal" ? t("Add step") : t("Add sub-issue")}
					</ContextMenuItem>
					{ws.isOwner ? (
						<ContextMenuItem onClick={() => setPausing(true)}>
							<PauseIcon {...icon} />
							{t("Pause agents…")}
						</ContextMenuItem>
					) : null}
					<ContextMenuItem variant="destructive" onClick={() => setDeleting(true)}>
						<Trash2Icon {...icon} />
						{issue.kind === "goal" ? t("Delete goal") : t("Delete issue")}
					</ContextMenuItem>
				</ContextMenuContent>
			</ContextMenu>
			<ConfirmDeleteIssue identifier={issue.identifier} goal={issue.kind === "goal"} onDeleted={onDeleted} open={deleting} onOpenChange={setDeleting} />
			{pausing ? <PauseDialog open issue={issue.identifier} onClose={() => setPausing(false)} /> : null}
		</>
	);
}

/** Asks before an issue is deleted, then deletes it: by its own button or by `open`. */
export function ConfirmDeleteIssue({
	identifier,
	goal,
	onDeleted,
	...control
}: {
	identifier: string;
	goal?: boolean;
	onDeleted?: () => void;
	trigger?: ReactElement;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const ws = useWorkspace();
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, identifier);
			toast.add({title: goal ? t("Goal {identifier} deleted", {identifier}) : t("Issue {identifier} deleted", {identifier})});
			onDeleted?.();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the issue.")), type: "error"});
		}
	};
	return (
		<Confirm
			{...control}
			title={t("Delete {identifier}?", {identifier})}
			description={goal
				? t("The goal, its discussion and files will be deleted forever. All its steps will stay in the issue list.")
				: t("The issue, its comments, files and history will be deleted forever. Its sub-issues will stay but lose their parent.")}
			action={goal ? t("Delete goal") : t("Delete issue")}
			onConfirm={() => void remove()}
		/>
	);
}
