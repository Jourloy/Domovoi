"use client";

import {CircleDashedIcon, FolderIcon, SignalIcon, TagIcon, TagsIcon, UserIcon} from "lucide-react";
import {Fragment, type ReactNode} from "react";
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@/components/cast/dropdown-menu";
import type {Issue} from "@/lib/api";
import {priorityNames, priorityOrder, startsBlock, statusesFor} from "@/lib/format";
import type {BulkChange} from "@/lib/issues";
import {t} from "@/lib/language";
import {PriorityIcon, StatusMark, UserAvatar} from "./icons";
import {LabelMark} from "./label";
import {useWorkspace} from "./workspace";

const icon = {"aria-hidden": true, size: 16, strokeWidth: 1.5} as const;

function Sub({label, glyph, children}: {label: string; glyph: ReactNode; children: ReactNode}) {
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger>
				{glyph}
				{label}
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent>{children}</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}

/**
 * Changes for many issues at once, as submenus of the menu of a status or of the chosen issues.
 * `statusId` is the status they all stand in: it is left out of the statuses to move to.
 */
export function BulkMenuItems({
	issues,
	statusId,
	onChange,
}: {
	issues: Issue[];
	statusId?: string;
	onChange: (change: BulkChange) => void;
}) {
	const ws = useWorkspace();
	const people = ws.members.filter(member => member.kind === "human");
	const agents = ws.members.filter(member => member.kind === "app");
	const projectOf = (issue: Issue) => ws.projects.find(project => project.id === issue.project?.id);
	const present = new Set(issues.flatMap(issue => issue.labels.map(label => label.id)));
	const labelsOn = ws.labels.filter(label => present.has(label.id));
	const item = (key: string, change: BulkChange, children: ReactNode) => (
		<DropdownMenuItem key={key} onClick={() => onChange(change)}>
			{children}
		</DropdownMenuItem>
	);
	return (
		<>
			<Sub label={statusId ? t("Move all to status") : t("Status")} glyph={<CircleDashedIcon {...icon} />}>
				{ws.statuses
					.filter(status => status.id !== statusId && issues.every(issue => statusesFor([status], projectOf(issue)).length))
					.map((status, index, shown) => (
						<Fragment key={status.id}>
							{startsBlock(status, index, shown) ? <DropdownMenuSeparator /> : null}
							{item(
								status.id,
								{statusId: status.id},
								<>
									<StatusMark status={status} statuses={ws.statuses} />
									{status.name}
								</>
							)}
						</Fragment>
					))}
			</Sub>
			<Sub label={t("Priority")} glyph={<SignalIcon {...icon} />}>
				{priorityOrder.map(priority =>
					item(
						String(priority),
						{priority},
						<>
							<PriorityIcon priority={priority} />
							{priorityNames[priority]}
						</>
					)
				)}
			</Sub>
			<Sub label={t("Assignee")} glyph={<UserIcon {...icon} />}>
				{item("none", {assigneeId: null}, t("No assignee"))}
				{people.length ? <DropdownMenuSeparator /> : null}
				{people.map(member =>
					item(
						member.id,
						{assigneeId: member.id},
						<>
							<UserAvatar user={member} size="sm" />
							{member.name || t("No name")}
						</>
					)
				)}
				{agents.length ? <DropdownMenuSeparator /> : null}
				{agents.map(member =>
					item(
						member.id,
						{assigneeId: member.id},
						<>
							<UserAvatar user={member} size="sm" />
							{t("{name} · agent", {name: member.name})}
						</>
					)
				)}
			</Sub>
			{ws.labels.length ? (
				<Sub label={t("Add label")} glyph={<TagIcon {...icon} />}>
					{ws.labels.map(label =>
						item(
							label.id,
							{addLabel: label.id},
							<>
								<LabelMark {...label} />
								{label.name}
							</>
						)
					)}
				</Sub>
			) : null}
			{labelsOn.length ? (
				<Sub label={t("Remove label")} glyph={<TagsIcon {...icon} />}>
					{labelsOn.map(label =>
						item(
							label.id,
							{removeLabel: label.id},
							<>
								<LabelMark {...label} />
								{label.name}
							</>
						)
					)}
				</Sub>
			) : null}
			{ws.projects.length ? (
				<Sub label={t("Project")} glyph={<FolderIcon {...icon} />}>
					{item("none", {projectId: null}, t("No project"))}
					<DropdownMenuSeparator />
					{ws.projects.map(project =>
						item(
							project.id,
							{projectId: project.id},
							<>
								<LabelMark color={project.color} icon={project.icon} />
								{project.name}
							</>
						)
					)}
				</Sub>
			) : null}
		</>
	);
}
