"use client";

import {CalendarIcon, FolderIcon, RepeatIcon, TagIcon} from "lucide-react";
import {Fragment, useId, useState, type ReactNode} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Calendar} from "@jourloy/00/ui/calendar";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {parsePickerDate, toIsoDate} from "@jourloy/00/ui/date-picker";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@jourloy/00/cast/dropdown-menu";
import {Input} from "@jourloy/00/ui/input";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import type {Label, Member, Priority, Project, Status, User} from "@/lib/api";
import {formatDay, priorityNames, priorityOrder, startsBlock} from "@/lib/format";
import {locale, t} from "@/lib/language";
import type {RepeatUnit} from "@/lib/recurrences";
import {LabelMark, ProjectMark} from "./label";
import {PriorityIcon, StatusMark, UserAvatar} from "./icons";
import styles from "./pickers.module.css";

const NONE = "__none__";

type Layout = "row" | "chip" | "icon";

function Trigger({label, layout, children}: {label: string; layout: Layout; children: ReactNode}) {
	return (
		<DropdownMenuTrigger
			render={
				<Button
					variant={layout === "chip" ? "outline" : "ghost"}
					size={layout === "icon" ? "icon-sm" : "sm"}
					className={styles[layout]}
				/>
			}
			aria-label={label}
		>
			{children}
		</DropdownMenuTrigger>
	);
}

/** The choices of a status, for the picker and for the context menu of an issue; the same goes for the other options here. */
export function StatusOptions({statuses, value, onChange}: {statuses: Status[]; value: Status; onChange: (status: Status) => void}) {
	return (
		<DropdownMenuRadioGroup
			value={value.id}
			onValueChange={id => {
				const next = statuses.find(status => status.id === id);
				if (next && next.id !== value.id) onChange(next);
			}}
		>
			{statuses.map((status, index) => (
				<Fragment key={status.id}>
					{startsBlock(status, index, statuses) ? <DropdownMenuSeparator /> : null}
					<DropdownMenuRadioItem closeOnClick value={status.id}>
						<StatusMark status={status} statuses={statuses} />
						{status.name}
					</DropdownMenuRadioItem>
				</Fragment>
			))}
		</DropdownMenuRadioGroup>
	);
}

export function StatusPicker({
	statuses,
	value,
	onChange,
	layout = "row",
}: {
	statuses: Status[];
	value: Status;
	onChange: (status: Status) => void;
	layout?: Layout;
}) {
	return (
		<DropdownMenu>
			<Trigger label={t("Status: {name}", {name: value.name})} layout={layout}>
				<StatusMark status={value} statuses={statuses} />
				<span className={layout === "icon" ? styles.srOnly : styles.text}>{value.name}</span>
			</Trigger>
			<DropdownMenuContent>
				<StatusOptions statuses={statuses} value={value} onChange={onChange} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function PriorityOptions({value, onChange}: {value: Priority; onChange: (priority: Priority) => void}) {
	return (
		<DropdownMenuRadioGroup
			value={String(value)}
			onValueChange={next => {
				const priority = Number(next) as Priority;
				if (priority !== value) onChange(priority);
			}}
		>
			{priorityOrder.map(priority => (
				<DropdownMenuRadioItem closeOnClick key={priority} value={String(priority)}>
					<PriorityIcon priority={priority} />
					{priorityNames[priority]}
				</DropdownMenuRadioItem>
			))}
		</DropdownMenuRadioGroup>
	);
}

export function PriorityPicker({
	value,
	onChange,
	layout = "row",
}: {
	value: Priority;
	onChange: (priority: Priority) => void;
	layout?: Layout;
}) {
	return (
		<DropdownMenu>
			<Trigger label={t("Priority: {priority}", {priority: priorityNames[value]})} layout={layout}>
				<PriorityIcon priority={value} />
				<span className={layout === "icon" ? styles.srOnly : styles.text}>{priorityNames[value]}</span>
			</Trigger>
			<DropdownMenuContent>
				<PriorityOptions value={value} onChange={onChange} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function AssigneeOptions({
	members,
	value,
	onChange,
	none = t("No assignee"),
}: {
	members: Member[];
	value: User | null;
	onChange: (userId: string | null) => void;
	none?: string;
}) {
	const people = members.filter(member => member.kind === "human");
	const agents = members.filter(member => member.kind === "app");
	return (
		<DropdownMenuRadioGroup
			value={value?.id ?? NONE}
			onValueChange={id => {
				const next = id === NONE ? null : id;
				if (next !== (value?.id ?? null)) onChange(next);
			}}
		>
			<DropdownMenuRadioItem closeOnClick value={NONE}>{none}</DropdownMenuRadioItem>
			{people.length ? <DropdownMenuSeparator /> : null}
			{people.map(member => (
				<DropdownMenuRadioItem closeOnClick key={member.id} value={member.id}>
					<UserAvatar user={member} size="sm" />
					{member.name || t("No name")}
				</DropdownMenuRadioItem>
			))}
			{agents.length ? <DropdownMenuSeparator /> : null}
			{agents.map(member => (
				<DropdownMenuRadioItem closeOnClick key={member.id} value={member.id}>
					<UserAvatar user={member} size="sm" />
					{t("{name} · agent", {name: member.name})}
				</DropdownMenuRadioItem>
			))}
		</DropdownMenuRadioGroup>
	);
}

export function AssigneePicker({
	members,
	value,
	onChange,
	layout = "row",
	title = t("Assignee"),
	none = t("No assignee"),
}: {
	members: Member[];
	value: User | null;
	onChange: (userId: string | null) => void;
	layout?: Layout;
	/** The role being picked: an assignee by default, a project lead on the project page. */
	title?: string;
	none?: string;
}) {
	const text = value ? value.name : none;
	return (
		<DropdownMenu>
			<Trigger label={`${title}: ${text}`} layout={layout}>
				<UserAvatar user={value} size="sm" />
				<span className={layout === "icon" ? styles.srOnly : styles.text}>{text}</span>
			</Trigger>
			<DropdownMenuContent>
				<AssigneeOptions members={members} value={value} onChange={onChange} none={none} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function ProjectOptions({
	projects,
	value,
	onChange,
}: {
	projects: Project[];
	value: {id: string; name: string} | null;
	onChange: (projectId: string | null) => void;
}) {
	return (
		<DropdownMenuRadioGroup
			value={value?.id ?? NONE}
			onValueChange={id => {
				const next = id === NONE ? null : id;
				if (next !== (value?.id ?? null)) onChange(next);
			}}
		>
			<DropdownMenuRadioItem closeOnClick value={NONE}>{t("No project")}</DropdownMenuRadioItem>
			{projects.length ? <DropdownMenuSeparator /> : null}
			{projects.map(project => (
				<DropdownMenuRadioItem closeOnClick key={project.id} value={project.id}>
					<LabelMark color={project.color} icon={project.icon} />
					{project.name}
				</DropdownMenuRadioItem>
			))}
		</DropdownMenuRadioGroup>
	);
}

export function ProjectPicker({
	projects,
	value,
	onChange,
	layout = "row",
}: {
	projects: Project[];
	value: {id: string; name: string} | null;
	onChange: (projectId: string | null) => void;
	layout?: Layout;
}) {
	const text = value ? value.name : t("No project");
	return (
		<DropdownMenu>
			<Trigger label={t("Project: {text}", {text})} layout={layout}>
				{value ? <ProjectMark id={value.id} /> : <FolderIcon aria-hidden="true" size={16} strokeWidth={1.5} />}
				<span className={layout === "icon" ? styles.srOnly : styles.text}>{text}</span>
			</Trigger>
			<DropdownMenuContent>
				<ProjectOptions projects={projects} value={value} onChange={onChange} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Labels: tick existing ones or type a new name; a new label is created for the whole workspace. */
export function LabelsPicker({
	labels,
	value,
	onChange,
	onCreate,
	layout = "row",
}: {
	labels: Label[];
	value: Label[];
	onChange: (labelIds: string[]) => void;
	onCreate: (name: string) => Promise<Label>;
	layout?: Layout;
}) {
	const [query, setQuery] = useState("");
	const [busy, setBusy] = useState(false);
	const id = useId();
	const chosen = new Set(value.map(label => label.id));
	const needle = query.trim().toLowerCase();
	const shown = labels.filter(label => label.name.toLowerCase().includes(needle));
	const exact = labels.some(label => label.name.toLowerCase() === needle);
	const text = value.length ? value.map(label => label.name).join(", ") : t("No labels");

	const toggle = (labelId: string, on: boolean) => {
		const next = new Set(chosen);
		if (on) next.add(labelId);
		else next.delete(labelId);
		onChange([...next]);
	};
	const create = async () => {
		const name = query.trim();
		if (!name || exact) return;
		setBusy(true);
		try {
			const label = await onCreate(name);
			onChange([...chosen, label.id]);
			setQuery("");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Popover>
			<PopoverTrigger
				render={<Button variant={layout === "chip" ? "outline" : "ghost"} size="sm" className={styles[layout]} />}
				aria-label={t("Labels: {text}", {text})}
			>
				{value.length ? null : <TagIcon aria-hidden="true" size={16} strokeWidth={1.5} />}
				<span className={layout === "icon" ? styles.srOnly : styles.text}>
					{value.length
						? value.map(label => (
								<span key={label.id} className={styles.labelName}>
									<LabelMark {...label} /> {label.name}
								</span>
							))
						: text}
				</span>
			</PopoverTrigger>
			<PopoverContent aria-label={t("Labels")} className={styles.popover}>
				<form
					className={styles.labelForm}
					onSubmit={event => {
						event.preventDefault();
						void create();
					}}
				>
					<Input
						aria-label={t("Find or create a label")}
						placeholder={t("Find or create")}
						value={query}
						maxLength={40}
						onChange={event => setQuery(event.target.value)}
					/>
				</form>
				<ul className={styles.checkList}>
					{shown.map(label => (
						<li key={label.id}>
							<label className={styles.check} htmlFor={`${id}-${label.id}`}>
								<Checkbox
									id={`${id}-${label.id}`}
									checked={chosen.has(label.id)}
									onCheckedChange={on => toggle(label.id, on)}
								/>
								<LabelMark {...label} />
								<span>{label.name}</span>
							</label>
						</li>
					))}
				</ul>
				{needle && !exact ? (
					<Button variant="outline" size="sm" disabled={busy} onClick={() => void create()}>
						{t("Create label “{query}”", {query: query.trim()})}
					</Button>
				) : null}
				{!needle && labels.length === 0 ? <p className={styles.hint}>{t("No labels yet. Enter a name to create the first one.")}</p> : null}
			</PopoverContent>
		</Popover>
	);
}

const repeatNames: Record<RepeatUnit, string> = {get day() { return t("Daily"); }, get week() { return t("Weekly"); }, get month() { return t("Monthly"); }};

/** Whether a new issue comes again; the rest of the schedule is in `RepeatFields`. */
export function RepeatPicker({
	value,
	onChange,
	required,
}: {
	value: RepeatUnit | null;
	onChange: (unit: RepeatUnit | null) => void;
	/** A recurring issue stays one: it is paused or deleted in its list. */
	required?: boolean;
}) {
	const text = value ? repeatNames[value] : t("Does not repeat");
	return (
		<DropdownMenu>
			<Trigger label={t("Repeats: {text}", {text})} layout="row">
				<RepeatIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span className={styles.text}>{text}</span>
			</Trigger>
			<DropdownMenuContent>
				<DropdownMenuRadioGroup
					value={value ?? NONE}
					onValueChange={next => {
						const unit = next === NONE ? null : (next as RepeatUnit);
						if (unit !== value) onChange(unit);
					}}
				>
					{required ? null : <DropdownMenuRadioItem closeOnClick value={NONE}>{t("Does not repeat")}</DropdownMenuRadioItem>}
					{(Object.keys(repeatNames) as RepeatUnit[]).map(unit => (
						<DropdownMenuRadioItem closeOnClick key={unit} value={unit}>{repeatNames[unit]}</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function DueDatePicker({
	value,
	onChange,
	title = t("Due date"),
	none = t("No due date"),
	remove = t("Remove due date"),
	soon,
}: {
	value: string | null;
	onChange: (day: string | null) => void;
	/** The day being picked: a due date by default, the next letter to a client on the page of a deal. */
	title?: string;
	none?: string;
	remove?: string;
	/** Only days to come may be chosen, the nearest by buttons. */
	soon?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const text = value ? formatDay(value) : none;
	const ahead = (days: number) => {
		const day = new Date();
		day.setDate(day.getDate() + days);
		return toIsoDate(day);
	};
	const date = value ? parsePickerDate(value) : undefined;
	const choose = (day: string | null) => {
		setOpen(false);
		if (day !== value) onChange(day);
	};
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				render={<Button variant="ghost" size="sm" className={styles.row} />}
				aria-label={`${title}: ${text}`}
			>
				<CalendarIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span className={styles.text}>{text}</span>
			</PopoverTrigger>
			<PopoverContent align="start" aria-label={title} className={styles.calendar}>
				{soon ? (
					<div className={styles.soon}>
						<Button variant="outline" size="sm" onClick={() => choose(ahead(1))}>{t("Tomorrow")}</Button>
						<Button variant="outline" size="sm" onClick={() => choose(ahead(3))}>{t("In 3 days")}</Button>
						<Button variant="outline" size="sm" onClick={() => choose(ahead(7))}>{t("In a week")}</Button>
					</div>
				) : null}
				<Calendar
					locale={{code: locale()}}
					mode="single"
					required
					autoFocus
					selected={date}
					defaultMonth={date}
					disabled={soon ? {before: new Date(new Date().setHours(24, 0, 0, 0))} : undefined}
					onSelect={day => choose(toIsoDate(day))}
				/>
				{value ? (
					<Button variant="outline" size="sm" onClick={() => choose(null)}>
						{remove}
					</Button>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

/** Typed dates are only `YYYY-MM-DD`: the design system reads 05/12/2026 day first, which is not how it reads in English. */
export const parseTypedDate = (text: string) => (/^\s*\d{4}-/.test(text) ? parsePickerDate(text) : undefined);
