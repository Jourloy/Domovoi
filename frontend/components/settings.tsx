"use client";

import {useSearchParams} from "next/navigation";
import {ArrowDownIcon, ArrowUpIcon, ChartColumnIcon, CopyIcon, PauseIcon, PlayIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {setAtmosphereMotionPaused, useAtmosphereMotion} from "@jourloy/00/components";
import {Button, buttonVariants} from "@jourloy/00/ui/button";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/ui/select";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@jourloy/00/ui/tabs";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type Agent, type Invite, type Label, type Status, type StatusType} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {archiveLimits, type ArchiveTerms} from "@/lib/archive";
import {ago, formatDateTime, startedStep, statusTypeNames, statusTypeOrder} from "@/lib/format";
import {defaultLook} from "@/lib/labels";
import {rich, t} from "@/lib/language";
import {YoutubeChannels} from "./youtube-channels";
import {AutomationSettings, useAutomation} from "./automation";
import {AgentServices} from "./agent-services";
import {AppearanceSettings} from "./appearance-settings";
import {Confirm} from "./confirm";
import {StatusIcon, UserAvatar} from "./icons";
import {LanguageMenu} from "./language-menu";
import {LabelLookPicker} from "./label";
import {NameEditor} from "./name-editor";
import {PageHeader} from "./page-header";
import {PasswordSettings} from "./password-settings";
import {PlanSettings} from "./plan-settings";
import {useSession} from "./session";
import {TeamSettings} from "./team";
import {TelegramChannels} from "./telegram-channels";
import {ServerSettings} from "./server-settings";
import {ServerUpdateSettings} from "./server-update";
import {TelegramSettings} from "./telegram-settings";
import {ThemeMenu} from "./theme-menu";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";

function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

async function copy(text: string, what: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: t("{what} copied", {what})});
	} catch {
		toast.add({title: t("Could not copy. Select the text and copy it manually."), type: "error"});
	}
}

function ProfileTab() {
	const {me, reloadMe} = useSession();
	const ws = useWorkspace();
	const motion = useAtmosphereMotion();
	const MotionIcon = motion === "paused" ? PlayIcon : PauseIcon;
	return (
		<section className={styles.stack} aria-labelledby="profile-title">
			<h2 id="profile-title" className={styles.h2}>
				{t("Profile")}
			</h2>
			<div className={styles.form}>
				<NameEditor
					label={t("Name")}
					value={me.user.name}
					onSave={async name => {
						try {
							await api.rename(name);
							await Promise.all([reloadMe(), ws.reload()]);
							toast.add({title: t("Name saved")});
						} catch (cause) {
							failed(cause, t("Could not save the name."));
						}
					}}
				/>
				<p className={styles.muted}>{t("Members of all your workspaces see this name.")}</p>
			</div>
			<section className={styles.stack} aria-labelledby="interface-title">
				<h3 id="interface-title" className={styles.h3}>
					{t("Interface")}
				</h3>
				<div className={styles.chips}>
					<LanguageMenu render={<Button variant="outline" />}>{t("Language")}</LanguageMenu>
					<ThemeMenu render={<Button variant="outline" />}>{t("Theme")}</ThemeMenu>
					{motion !== "off" ? (
						<Button variant="outline" onClick={() => setAtmosphereMotionPaused(motion !== "paused")}>
							<MotionIcon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
							{motion === "paused" ? t("Turn on animation") : t("Stop animation")}
						</Button>
					) : null}
				</div>
			</section>
			{me.selfHosted ? <PasswordSettings /> : null}
			<TelegramSettings />
			<AppearanceSettings />
		</section>
	);
}

function InvitesSection() {
	const ws = useWorkspace();
	const [invites, setInvites] = useState<Invite[] | null>(null);
	const [link, setLink] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		try {
			setInvites((await api.invites(ws.slug)).invites);
		} catch (cause) {
			failed(cause, t("Could not load the invites."));
			setInvites([]);
		}
	}, [ws.slug]);
	useEffect(() => {
		void load();
	}, [load]);

	const create = async () => {
		setBusy(true);
		try {
			const {invite} = await api.createInvite(ws.slug);
			setLink(`${window.location.origin}/invite/${invite.token}`);
			await load();
		} catch (cause) {
			failed(cause, t("Could not create the invite."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={styles.stack} aria-labelledby="invites-title">
			<h3 id="invites-title" className={styles.h3}>
				{t("Invites")}
			</h3>
			<p className={styles.muted}>
				{t("A link works for 7 days, and several people can join with it. Revoke the link once everyone has joined.")}
			</p>
			<div>
				<Button variant="outline" disabled={busy} aria-busy={busy || undefined} onClick={() => void create()}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Create link")}
				</Button>
			</div>
			{link ? (
				<div className={styles.stack}>
					<p className={styles.muted}>{t("The link is shown only once. Copy it and send it to the people you invite.")}</p>
					<code className={styles.secret}>{link}</code>
					<div>
						<Button variant="outline" onClick={() => void copy(link, t("Link"))}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Copy link")}
						</Button>
					</div>
				</div>
			) : null}
			{invites === null ? (
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" />{" "}{t("Loading invites")}
				</p>
			) : invites.length ? (
				<ul className={styles.rows}>
					{invites.map(invite => (
						<li key={invite.id} className={styles.rowItem}>
							<span className={styles.rowMain}>
								{t("Created by {name}, {ago}", {name: invite.createdBy.name, ago: ago(invite.createdAt)})}
							</span>
							<span className={styles.muted}>{t("until {dateTime}", {dateTime: formatDateTime(invite.expiresAt)})}</span>
							<span className={styles.rowActions}>
								<Confirm
									trigger={<Button variant="ghost" size="sm">{t("Revoke")}</Button>}
									title={t("Revoke the link?")}
									description={t("Anyone who still has it will not be able to join the workspace. Members who already joined will stay.")}
									action={t("Revoke")}
									onConfirm={() =>
										void api
											.revokeInvite(ws.slug, invite.id)
											.then(load)
											.catch(cause => failed(cause, t("Could not revoke the link.")))
									}
								/>
							</span>
						</li>
					))}
				</ul>
			) : (
				<p className={styles.muted}>{t("No active links.")}</p>
			)}
		</section>
	);
}

function ArchiveSection() {
	const ws = useWorkspace();
	const id = useId();
	const saved = ws.workspace.archive;
	const [terms, setTerms] = useState(saved);
	const [busy, setBusy] = useState(false);
	const [asking, setAsking] = useState(false);
	const changed = terms.archiveAfter !== saved.archiveAfter || terms.deleteAfter !== saved.deleteAfter;

	const save = async () => {
		setBusy(true);
		try {
			await api.setArchiveTerms(ws.slug, terms);
			await ws.reload();
			toast.add({title: t("Archive settings saved")});
		} catch (cause) {
			failed(cause, t("Could not save the archive settings."));
		} finally {
			setBusy(false);
		}
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		// A shorter term also reaches what is in the archive already.
		if (terms.deleteAfter < saved.deleteAfter) setAsking(true);
		else void save();
	};
	const field = (key: keyof ArchiveTerms, label: string) => (
		<Field>
			<FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
			<Input
				id={`${id}-${key}`}
				type="number"
				min={1}
				max={archiveLimits[key]}
				step={1}
				required
				value={terms[key] || ""}
				onChange={event => setTerms(current => ({...current, [key]: Number(event.target.value)}))}
			/>
		</Field>
	);

	return (
		<section className={styles.form} aria-labelledby="archive-title">
			<h3 id="archive-title" className={styles.h3}>
				{t("Archive")}
			</h3>
			<form className={styles.form} onSubmit={submit}>
				{field("archiveAfter", t("Archive after, days (1 to 30)"))}
				{field("deleteAfter", t("Delete from the archive after, days (1 to 180)"))}
				{changed ? (
					<div>
						<Button type="submit" variant="outline" disabled={busy} aria-busy={busy || undefined}>
							{t("Save")}
						</Button>
					</div>
				) : null}
			</form>
			<p className={styles.muted}>
				{rich("The first setting applies to done and canceled issues, 3D models and analysis reports. Videos move to the <a>archive</a> only together with their project.", {a: text => <Link href={`/w/${ws.slug}/archive`}>{text}</Link>})}
			</p>
			<Confirm
				open={asking}
				onOpenChange={setAsking}
				title={t("Shorten the storage time?")}
				description={t("Everything archived for longer than the new limit ({n} day) will be deleted within an hour, files included. It cannot be restored.|Everything archived for longer than the new limit ({n} days) will be deleted within an hour, files included. It cannot be restored.", {n: terms.deleteAfter})}
				action={t("Shorten")}
				onConfirm={() => void save()}
			/>
		</section>
	);
}

const roles = [
	{value: "owner", get label() { return t("Owner"); }},
	{value: "member", get label() { return t("Member"); }},
];

function WorkspaceTab() {
	const ws = useWorkspace();
	const router = useRouter();
	const {reloadMe} = useSession();
	const people = ws.members.filter(member => member.kind === "human");
	const owners = people.filter(member => member.role === "owner").length;

	const leave = async () => {
		try {
			await api.removeMember(ws.slug, ws.viewer.id);
			await reloadMe();
			router.replace("/onboarding");
		} catch (cause) {
			failed(cause, t("Could not leave the workspace."));
		}
	};

	return (
		<div className={styles.stack}>
			<section className={styles.form} aria-labelledby="workspace-title">
				<h2 id="workspace-title" className={styles.h2}>
					{t("Workspace")}
				</h2>
				{ws.isOwner ? (
					<NameEditor
						label={t("Name##of a thing")}
						value={ws.workspace.name}
						onSave={async name => {
							try {
								await api.renameWorkspace(ws.slug, name);
								await Promise.all([ws.reload(), reloadMe()]);
								toast.add({title: t("Name saved")});
							} catch (cause) {
								failed(cause, t("Could not save the name."));
							}
						}}
					/>
				) : (
					<p className={styles.muted}>{t("Only a workspace owner can change the name and members.")}</p>
				)}
				<p className={styles.muted}>{t("Issue numbers start with {key}. The key is set when the workspace is created and cannot be changed.", {key: ws.workspace.key})}</p>
			</section>
			<section className={styles.stack} aria-labelledby="members-title">
				<h3 id="members-title" className={styles.h3}>
					{t("Members")}
				</h3>
				<ul className={styles.rows}>
					{people.map(member => {
						const self = member.id === ws.viewer.id;
						const lastOwner = member.role === "owner" && owners === 1;
						return (
							<li key={member.id} className={styles.rowItem}>
								<span className={styles.rowMain}>
									<UserAvatar user={member} size="lg" />
									<span className={styles.rowName}>
										{member.name || t("No name")}
										{self ? t(" (you)") : ""}
									</span>
								</span>
								<span className={styles.rowActions}>
									{ws.isOwner && !lastOwner ? (
										<Select
											items={roles}
											value={member.role}
											onValueChange={role =>
												role &&
												void api
													.setRole(ws.slug, member.id, role as "owner" | "member")
													.then(ws.reload)
													.catch(cause => failed(cause, t("Could not change the role.")))
											}
										>
											<SelectTrigger size="sm" className={styles.role} aria-label={t("Role: {name}", {name: member.name})}>
												<SelectValue />
											</SelectTrigger>
											<SelectContent alignItemWithTrigger={false}>
												{roles.map(role => (
													<SelectItem key={role.value} value={role.value}>
														{role.label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									) : (
										<span className={styles.muted}>{member.role === "owner" ? t("Owner") : t("Member")}</span>
									)}
									{ws.isOwner && !self ? (
										<Confirm
											trigger={<Button variant="ghost" size="sm">{t("Remove")}</Button>}
											title={member.name ? t("Remove {name} from the workspace?", {name: member.name}) : t("Remove the member from the workspace?")}
											description={t("Their issues and comments will stay, and issues assigned to them will have no assignee.")}
											action={t("Remove")}
											onConfirm={() =>
												void api
													.removeMember(ws.slug, member.id)
													.then(ws.reload)
													.catch(cause => failed(cause, t("Could not remove the member.")))
											}
										/>
									) : null}
								</span>
							</li>
						);
					})}
				</ul>
				{owners === 1 && ws.isOwner ? (
					<p className={styles.muted}>{t("You are the only owner. To leave, make someone else an owner first.")}</p>
				) : (
					<div>
						<Confirm
							trigger={<Button variant="outline">{t("Leave workspace")}</Button>}
							title={t("Leave “{name}”?", {name: ws.workspace.name})}
							description={t("You will need a new invite to come back. Your issues and comments will stay.")}
							action={t("Leave")}
							onConfirm={() => void leave()}
						/>
					</div>
				)}
			</section>
			{ws.isOwner ? <InvitesSection /> : null}
			{ws.isOwner ? <ArchiveSection /> : null}
		</div>
	);
}

function DeleteStatus({status}: {status: Status}) {
	const ws = useWorkspace();
	const others = ws.statuses.filter(item => item.id !== status.id);
	const [open, setOpen] = useState(false);
	const [moveTo, setMoveTo] = useState(others[0]?.id ?? "");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const id = useId();

	const remove = async () => {
		setBusy(true);
		setError(null);
		try {
			await api.deleteStatus(ws.slug, status.id, moveTo || undefined);
			await ws.reload();
			setOpen(false);
		} catch (cause) {
			setError(errorText(cause, t("Could not delete the status.")));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<Button variant="ghost" size="icon" aria-label={t("Delete status {name}", {name: status.name})} onClick={() => setOpen(true)}>
				<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent closeLabel={t("Close")}>
					<DialogHeader>
						<DialogTitle>{t("Delete status “{name}”?", {name: status.name})}</DialogTitle>
						<DialogDescription>{t("Issues with this status will move to the one you choose.")}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>{t("Move issues to")}</FieldLabel>
						<NativeSelect id={id} value={moveTo} onChange={event => setMoveTo(event.target.value)}>
							{others.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{item.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</Field>
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							{t("Cancel")}
						</Button>
						<Button variant="destructive" disabled={busy} aria-busy={busy || undefined} onClick={() => void remove()}>
							{t("Delete status")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

function NewStatus() {
	const ws = useWorkspace();
	const id = useId();
	const typeId = useId();
	const [name, setName] = useState("");
	const [type, setType] = useState<StatusType>("started");
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		setBusy(true);
		try {
			await api.createStatus(ws.slug, {name: name.trim(), type});
			await ws.reload();
			setName("");
		} catch (cause) {
			failed(cause, t("Could not add the status."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<form className={styles.inline} onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor={id}>{t("New status")}</FieldLabel>
				<Input id={id} value={name} maxLength={40} placeholder={t("For example, In Review")} onChange={event => setName(event.target.value)} />
			</Field>
			<Field>
				<FieldLabel htmlFor={typeId}>{t("Group")}</FieldLabel>
				<NativeSelect id={typeId} value={type} onChange={event => setType(event.target.value as StatusType)}>
					{statusTypeOrder.map(item => (
						<NativeSelectOption key={item} value={item}>
							{statusTypeNames[item]}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			<Button type="submit" variant="outline" disabled={busy || !name.trim()} aria-busy={busy || undefined}>
				{t("Add")}
			</Button>
		</form>
	);
}

function StatusesTab() {
	const ws = useWorkspace();
	const update = (status: Status, input: {name?: string; type?: StatusType; position?: number}) =>
		api
			.updateStatus(ws.slug, status.id, input)
			.then(ws.reload)
			.catch(cause => failed(cause, t("Could not change the status.")));

	return (
		<div className={styles.stack}>
			<h2 className={styles.h2}>{t("Statuses")}</h2>
			<p className={styles.muted}>
				{t("Statuses go on the board from left to right in this order. A workspace always keeps at least one status in each of the groups “{unstarted}”, “{completed}” and “{canceled}”.", {unstarted: statusTypeNames.unstarted, completed: statusTypeNames.completed, canceled: statusTypeNames.canceled})}
			</p>
			<ul className={styles.rows} aria-label={t("Statuses")}>
				{ws.statuses.map((status, index) => (
					<li key={status.id} className={styles.rowItem}>
						<span className={styles.rowMain}>
							<StatusIcon type={status.type} step={startedStep(status, ws.statuses)} />
							<NameEditor label={t("Name of status {name}", {name: status.name})} value={status.name} maxLength={40} onSave={name => update(status, {name})} />
						</span>
						<span className={styles.rowActions}>
							<NativeSelect
								aria-label={t("Group of status {name}", {name: status.name})}
								value={status.type}
								onChange={event => void update(status, {type: event.target.value as StatusType})}
							>
								{statusTypeOrder.map(item => (
									<NativeSelectOption key={item} value={item}>
										{statusTypeNames[item]}
									</NativeSelectOption>
								))}
							</NativeSelect>
							<Button
								variant="ghost"
								size="icon"
								aria-label={t("Move status {name} up", {name: status.name})}
								disabled={index === 0}
								onClick={() => void update(status, {position: index - 1})}
							>
								<ArrowUpIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label={t("Move status {name} down", {name: status.name})}
								disabled={index === ws.statuses.length - 1}
								onClick={() => void update(status, {position: index + 1})}
							>
								<ArrowDownIcon aria-hidden="true" strokeWidth={1.5} />
							</Button>
							<DeleteStatus status={status} />
						</span>
					</li>
				))}
			</ul>
			<NewStatus />
		</div>
	);
}

function LabelsTab() {
	const ws = useWorkspace();
	const id = useId();
	const [name, setName] = useState("");
	const [look, setLook] = useState(defaultLook);

	const update = (label: Label, change: Partial<Label>, fallback: string) =>
		api
			.updateLabel(ws.slug, label.id, change)
			.then(ws.reload)
			.catch(cause => failed(cause, fallback));
	const create = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		try {
			await api.createLabel(ws.slug, {name: name.trim(), ...look});
			await ws.reload();
			setName("");
			setLook(defaultLook);
		} catch (cause) {
			failed(cause, t("Could not create the label."));
		}
	};

	return (
		<section className={styles.stack} aria-labelledby="labels-title">
			<h2 id="labels-title" className={styles.h2}>
				{t("Labels")}
			</h2>
			<p className={styles.muted}>{t("Labels are shared by all projects of the workspace.")}</p>
			{ws.labels.length ? (
				<ul className={styles.rows}>
					{ws.labels.map(label => (
						<li key={label.id} className={styles.rowItem}>
							<span className={styles.rowMain}>
								<LabelLookPicker
									label={t("Color and icon of label {name}", {name: label.name})}
									value={label}
									onChange={change => void update(label, change, t("Could not change the label."))}
								/>
								<NameEditor
									label={t("Name of label {name}", {name: label.name})}
									value={label.name}
									maxLength={40}
									onSave={next => update(label, {name: next}, t("Could not rename the label."))}
								/>
							</span>
							<span className={styles.rowActions}>
								<Confirm
									trigger={
										<Button variant="ghost" size="icon" aria-label={t("Delete label {name}", {name: label.name})}>
											<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
										</Button>
									}
									title={t("Delete label “{name}”?", {name: label.name})}
									description={t("The label will be removed from all issues. This cannot be undone.")}
									action={t("Delete label")}
									onConfirm={() =>
										void api
											.deleteLabel(ws.slug, label.id)
											.then(ws.reload)
											.catch(cause => failed(cause, t("Could not delete the label.")))
									}
								/>
							</span>
						</li>
					))}
				</ul>
			) : (
				<p className={styles.muted}>{t("No labels yet.")}</p>
			)}
			<form className={styles.newLabel} onSubmit={create}>
				<LabelLookPicker label={t("Color and icon of the new label")} value={look} onChange={change => setLook({...look, ...change})} />
				<Field>
					<FieldLabel htmlFor={id}>{t("New label")}</FieldLabel>
					<Input id={id} value={name} maxLength={40} placeholder={t("For example, Bug")} onChange={event => setName(event.target.value)} />
				</Field>
				<Button type="submit" variant="outline" disabled={!name.trim()}>
					{t("Add")}
				</Button>
			</form>
		</section>
	);
}

function SecretKey({value, onClose}: {value: string | null; onClose: () => void}) {
	return (
		<Dialog open={value !== null} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Agent key")}</DialogTitle>
					<DialogDescription>
						{t("The key is shown only once. Save it in the agent's settings: nobody can see it after you close this window.")}
					</DialogDescription>
				</DialogHeader>
				<code className={styles.secret}>{value}</code>
				<DialogFooter>
					<Button variant="outline" onClick={() => value && void copy(value, t("Key"))}>
						<CopyIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Copy")}
					</Button>
					<Button onClick={onClose}>{t("Done")}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Agents for other programs, through the API or MCP, and the names and keys of all of them. Rarely needed: folded away. */
function AgentsTab() {
	const ws = useWorkspace();
	const id = useId();
	const [automation] = useAutomation();
	/** The tray app gets the keys of its agents itself, through the browser. */
	const inApp = (agent: Agent) => computersOf(automation).some(computer => computer.agents.some(item => item.id === agent.id));
	const [agents, setAgents] = useState<Agent[] | null>(null);
	const [name, setName] = useState("");
	const [secret, setSecret] = useState<string | null>(null);
	const [origin, setOrigin] = useState("");

	const load = useCallback(async () => {
		try {
			setAgents((await api.agents(ws.slug)).agents);
		} catch (cause) {
			failed(cause, t("Could not load the agents."));
			setAgents([]);
		}
	}, [ws.slug]);
	useEffect(() => {
		setOrigin(window.location.origin);
		void load();
	}, [load]);

	const create = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		try {
			const result = await api.createAgent(ws.slug, name.trim());
			setSecret(result.key);
			setName("");
			await Promise.all([load(), ws.reload()]);
		} catch (cause) {
			failed(cause, t("Could not add the agent."));
		}
	};
	const newKey = (agent: Agent) =>
		api
			.createKey(ws.slug, agent.id)
			.then(result => {
				setSecret(result.key);
				return load();
			})
			.catch(cause => failed(cause, t("Could not issue a key.")));

	return (
		<Collapsible className={styles.stack}>
			<div className={styles.stack}>
				<CollapsibleTrigger className={styles.foldTitle}>{t("Other programs, names and keys")}</CollapsibleTrigger>
				<p className={styles.muted}>
					{t("The Domovoi app adds agents and gets their keys on its own. Here you connect another program through the API or MCP, and rename or disconnect agents.")}
				</p>
			</div>
			<CollapsibleContent className={styles.stack}>
			<p className={styles.muted}>
				{t("An agent is a workspace member with its own name and key. Issues are assigned to it, and it writes comments and changes statuses. You need the key and address below only to connect another program through the API or MCP.")}
			</p>
			<p className={styles.muted}>
				{t("Claude Code, Codex and Antigravity on a computer with the Domovoi app connect to MCP without a key. The command for each agent is in the app, on the Agents page.")}
			</p>
			<p className={styles.muted}>
				{t("A key gives access only to this workspace. To cut off the app on a lost computer, disconnect it above, in the list of computers.")}
			</p>
			<dl className={styles.stack}>
				<div>
					<dt className={styles.rowName}>{t("MCP address")}</dt>
					<dd className={styles.inline}>
						<code className={styles.secret}>{origin}/api/v1/mcp</code>
						<Button variant="outline" onClick={() => void copy(`${origin}/api/v1/mcp`, t("Address"))}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Copy")}
						</Button>
					</dd>
				</div>
				<div>
					<dt className={styles.rowName}>{t("Request header")}</dt>
					<dd className={styles.muted}>{t("Authorization: Bearer and the agent key")}</dd>
				</div>
			</dl>
			<form className={`${styles.inline} ${styles.form}`} onSubmit={create}>
				<Field>
					<FieldLabel htmlFor={id}>{t("Agent name")}</FieldLabel>
					<Input id={id} value={name} maxLength={80} placeholder={t("For example, codex")} onChange={event => setName(event.target.value)} />
				</Field>
				<Button type="submit" disabled={!name.trim()}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Add agent")}
				</Button>
			</form>
			{agents === null ? (
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" />{" "}{t("Loading agents")}
				</p>
			) : agents.length === 0 ? (
				<p className={styles.muted}>{t("No agents yet.")}</p>
			) : (
				agents.map(agent => (
					<article key={agent.id} className={styles.stack} aria-labelledby={`agent-${agent.id}`}>
						<div className={styles.rowItem}>
							<span className={styles.rowMain}>
								<UserAvatar user={agent} size="lg" />
								<h3 id={`agent-${agent.id}`} className={styles.h3}>
									{agent.name}
								</h3>
							</span>
							<span className={styles.rowActions}>
								{inApp(agent) ? (
									<span className={styles.muted}>{t("The app issues the key")}</span>
								) : (
									<Button variant="outline" size="sm" onClick={() => void newKey(agent)}>
										{t("New key")}
									</Button>
								)}
								<Confirm
									trigger={<Button variant="ghost" size="sm">{t("Disconnect")}</Button>}
									title={t("Disconnect agent {name}?", {name: agent.name})}
									description={t("All its keys will stop working, and its issues will have no assignee. Comments and authorship will stay.")}
									action={t("Disconnect")}
									onConfirm={() =>
										void api
											.disableAgent(ws.slug, agent.id)
											.then(() => Promise.all([load(), ws.reload()]))
											.catch(cause => failed(cause, t("Could not disconnect the agent.")))
									}
								/>
							</span>
						</div>
						<NameEditor
							label={t("Agent name")}
							value={agent.name}
							onSave={next =>
								api
									.renameAgent(ws.slug, agent.id, next)
									.then(() => Promise.all([load(), ws.reload()]))
									.then(() => undefined)
									.catch(cause => failed(cause, t("Could not rename the agent.")))
							}
						/>
						{agent.keys.length ? (
							<ul className={styles.rows} aria-label={t("Keys of agent {name}", {name: agent.name})}>
								{agent.keys.map(key => (
									<li key={key.id} className={styles.rowItem}>
										<span className={styles.rowMain}>
											<code>{key.prefix}…</code>
										</span>
										<span className={styles.muted}>
											{key.lastUsedAt ? t("issued {ago}, used {ago2}", {ago: ago(key.createdAt), ago2: ago(key.lastUsedAt)}) : t("issued {ago}, never used", {ago: ago(key.createdAt)})}
										</span>
										<span className={styles.rowActions}>
											<Confirm
												trigger={<Button variant="ghost" size="sm">{t("Revoke")}</Button>}
												title={t("Revoke the key?")}
												description={t("Agent {name} will not be able to use this key. Its other keys will keep working.", {name: agent.name})}
												action={t("Revoke")}
												onConfirm={() =>
													void api
														.revokeKey(ws.slug, agent.id, key.id)
														.then(load)
														.catch(cause => failed(cause, t("Could not revoke the key.")))
												}
											/>
										</span>
									</li>
								))}
							</ul>
						) : (
							<p className={styles.muted}>
								{inApp(agent)
									? t("No active keys. Sign in to the Domovoi app again so that it gets a new one.")
									: t("No active keys. Issue a new one so that the agent can work again.")}
							</p>
						)}
					</article>
				))
			)}
			<SecretKey value={secret} onClose={() => setSecret(null)} />
			</CollapsibleContent>
		</Collapsible>
	);
}

export function SettingsPage() {
	const {me} = useSession();
	const ws = useWorkspace();
	const tab = useSearchParams().get("tab");
	return (
		<>
			<PageHeader
				title={t("Settings")}
				actions={ws.isOwner ? (
					<Link href={`/w/${ws.slug}/stats`} className={buttonVariants({variant: "outline"})}>
						<ChartColumnIcon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
						{t("Agent statistics")}
					</Link>
				) : null}
			/>
			<Tabs defaultValue={tab === "workspace" || tab === "telegram" || (tab === "plan" && !me.selfHosted) || (tab === "server" && me.selfHosted && me.admin) || (ws.isOwner && (tab === "team" || tab === "agents" || tab === "channels" || tab === "services")) ? tab : "profile"} className={styles.tabs}>
				<TabsList variant="line">
					<TabsTrigger value="profile">{t("Profile")}</TabsTrigger>
					{me.selfHosted ? null : <TabsTrigger value="plan">{t("Plan")}</TabsTrigger>}
					<TabsTrigger value="workspace">{t("Workspace")}</TabsTrigger>
					<TabsTrigger value="statuses">{t("Statuses")}</TabsTrigger>
					<TabsTrigger value="labels">{t("Labels")}</TabsTrigger>
					{ws.isOwner ? <TabsTrigger value="channels">{t("Channels")}</TabsTrigger> : null}
					<TabsTrigger value="telegram">Telegram</TabsTrigger>
					{ws.isOwner ? <TabsTrigger value="team">{t("Team")}</TabsTrigger> : null}
					{ws.isOwner ? <TabsTrigger value="agents">{t("Agents")}</TabsTrigger> : null}
					{ws.isOwner ? <TabsTrigger value="services">{t("Services")}</TabsTrigger> : null}
					{me.selfHosted && me.admin ? <TabsTrigger value="server">{t("Server")}</TabsTrigger> : null}
				</TabsList>
				{ws.isOwner ? (
					<TabsContent value="services">
						<AgentServices />
					</TabsContent>
				) : null}
				{ws.isOwner ? (
					<TabsContent value="channels">
						<YoutubeChannels />
					</TabsContent>
				) : null}
				{me.selfHosted && me.admin ? (
					<TabsContent value="server" className={styles.agentsTab}>
						<ServerUpdateSettings />
						<ServerSettings />
					</TabsContent>
				) : null}
				<TabsContent value="telegram">
					<TelegramChannels />
				</TabsContent>
				<TabsContent value="profile">
					<ProfileTab />
				</TabsContent>
				{me.selfHosted ? null : (
					<TabsContent value="plan">
						<PlanSettings />
					</TabsContent>
				)}
				<TabsContent value="workspace">
					<WorkspaceTab />
				</TabsContent>
				<TabsContent value="statuses">
					<StatusesTab />
				</TabsContent>
				<TabsContent value="labels">
					<LabelsTab />
				</TabsContent>
				{ws.isOwner ? (
					<TabsContent value="team" className={styles.agentsTab}>
						<TeamSettings />
					</TabsContent>
				) : null}
				{ws.isOwner ? (
					<TabsContent value="agents" className={styles.agentsTab}>
						<AutomationSettings />
						<AgentsTab />
					</TabsContent>
				) : null}
			</Tabs>
		</>
	);
}
