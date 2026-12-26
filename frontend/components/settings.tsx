"use client";

import {useSearchParams} from "next/navigation";
import {ChartColumnIcon, CopyIcon, PauseIcon, PlayIcon, PlusIcon} from "lucide-react";
import {useTheme} from "next-themes";
import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode} from "react";
import {
	AtmosphereMerge,
	atmosphereDropGroupProps,
	atmosphereDropProps,
	setAtmosphereMotionPaused,
	useAtmosphereMotion,
} from "@jourloy/00/components";
import {Button, buttonVariants} from "@jourloy/00/ui/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOptGroup, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/ui/select";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {api, type Invite} from "@/lib/api";
import {archiveLimits, type ArchiveTerms} from "@/lib/archive";
import {ago, formatDateTime} from "@/lib/format";
import {language, rich, t} from "@/lib/language";
import {languageCodes, languages} from "@/lib/language/list";
import {ComputersSettings} from "./agent-computers";
import {ProjectsSettings} from "./agent-projects";
import {RulesSettings} from "./agent-rules";
import {AgentServices} from "./agent-services";
import {AppearanceSettings} from "./appearance-settings";
import {Confirm} from "./confirm";
import {copy, failed} from "./feedback";
import {UserAvatar} from "./icons";
import {read} from "./language-menu";
import {NameEditor} from "./name-editor";
import {PageHeader} from "./page-header";
import {PasswordSettings} from "./password-settings";
import {PlanSettings} from "./plan-settings";
import {ProgramsSettings} from "./settings-programs";
import {Panel} from "./settings-panel";
import {ServerSettings} from "./server-settings";
import {ServerUpdateSettings} from "./server-update";
import {useSession} from "./session";
import {LabelsSettings, StatusesSettings} from "./settings-statuses";
import {TeamSettings} from "./team";
import {TelegramChannels} from "./telegram-channels";
import {TelegramSettings} from "./telegram-settings";
import {modes} from "./theme-menu";
import {useWorkspace} from "./workspace";
import {YoutubeChannels} from "./youtube-channels";
import styles from "./app.module.css";
import own from "./settings.module.css";

function ProfilePage() {
	const {me, reloadMe} = useSession();
	const ws = useWorkspace();
	return (
		<>
			<Panel>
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
			</Panel>
			<Panel>
				<TelegramSettings />
			</Panel>
			{me.selfHosted ? (
				<Panel>
					<PasswordSettings />
				</Panel>
			) : null}
		</>
	);
}

/** Everything is in sight: a language nobody around can read is not to be looked for in a menu. */
function LookPage() {
	const motion = useAtmosphereMotion();
	const MotionIcon = motion === "paused" ? PlayIcon : PauseIcon;
	const {theme, setTheme} = useTheme();
	return (
		<>
			<Panel title={t("Language")}>
				<div className={styles.chips}>
					{languageCodes.map(code => (
						<Button
							key={code}
							type="button"
							lang={code}
							variant={code === language() ? "default" : "outline"}
							aria-pressed={code === language()}
							onClick={() => (code === language() ? undefined : read(code))}
						>
							{languages[code].name}
						</Button>
					))}
				</div>
			</Panel>
			<Panel title={t("Theme")}>
				<div className={styles.chips}>
					{modes.map(({value, label, Icon}) => (
						<Button key={value} type="button" variant={value === theme ? "default" : "outline"} aria-pressed={value === theme} onClick={() => setTheme(value)}>
							<Icon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
							{label}
						</Button>
					))}
				</div>
				{motion !== "off" ? (
					<div>
						<Button variant="outline" onClick={() => setAtmosphereMotionPaused(motion !== "paused")}>
							<MotionIcon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
							{motion === "paused" ? t("Turn on animation") : t("Stop animation")}
						</Button>
					</div>
				) : null}
			</Panel>
			<Panel>
				<AppearanceSettings />
			</Panel>
		</>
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
		<Panel
			title={t("Invites")}
			note={t("A link works for 7 days, and several people can join with it. Revoke the link once everyone has joined.")}
			action={
				<Button variant="outline" disabled={busy} aria-busy={busy || undefined} onClick={() => void create()}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Create link")}
				</Button>
			}
		>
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
		</Panel>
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
		<Panel title={t("Archive")}>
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
		</Panel>
	);
}

const roles = [
	{value: "owner", get label() { return t("Owner"); }},
	{value: "member", get label() { return t("Member"); }},
];

function GeneralPage() {
	const ws = useWorkspace();
	const {reloadMe} = useSession();
	return (
		<>
			<Panel>
				<div className={styles.form}>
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
				</div>
			</Panel>
			{ws.isOwner ? <ArchiveSection /> : null}
		</>
	);
}

function MembersPage() {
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
		<>
			<Panel>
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
			</Panel>
			{ws.isOwner ? <InvitesSection /> : null}
		</>
	);
}

type Item = {id: string; name: string; about: string; page: () => ReactNode};
type Section = {title: string; items: Item[]};

/** The menu: whose settings they are first, then one subject a page. What a person may not change is not in it. */
function sectionsFor({owner, selfHosted, admin}: {owner: boolean; selfHosted: boolean; admin: boolean}): Section[] {
	const item = (id: string, name: string, about: string, page: () => ReactNode, shown = true): Item[] => (shown ? [{id, name, about, page}] : []);
	return [
		{
			title: t("You"),
			items: [
				...item("profile", t("Profile"), t("Your name and how Domovoi reaches you."), () => <ProfilePage />),
				...item("look", t("Language and look"), t("How Domovoi looks to you, and how others see you."), () => <LookPage />),
				...item("plan", t("Plan"), t("What your plan covers and how much of it is used."), () => <PlanSettings />, !selfHosted),
			],
		},
		{
			title: t("Workspace"),
			items: [
				...item("workspace", t("General"), t("The name of the workspace and how long its archive is kept."), () => <GeneralPage />),
				...item("members", t("Members"), t("Who works here and how to invite others."), () => <MembersPage />),
				...item("statuses", t("Statuses and labels"), t("The stages issues go through and what marks them."), () => (
					<>
						<StatusesSettings />
						<LabelsSettings />
					</>
				)),
				...item("server", t("Server"), t("The version of this server and what it reports."), () => (
					<>
						<Panel>
							<ServerUpdateSettings />
						</Panel>
						<Panel>
							<ServerSettings />
						</Panel>
					</>
				), selfHosted && admin),
			],
		},
		{
			title: t("Agents"),
			items: owner
				? [
						...item("team", t("Team"), t("Which agents take issues from their statuses, and who does what."), () => <TeamSettings />),
						...item("computers", t("Computers"), t("Where agents run and how much they do at once."), () => <ComputersSettings />),
						...item("projects", t("Projects"), t("Where agents may work, and on which computer."), () => <ProjectsSettings />),
						...item("rules", t("Rules"), t("What agents follow in every run."), () => <RulesSettings />),
					]
				: [],
		},
		{
			title: t("Connections"),
			items: [
				...item("channels", t("Channels"), owner ? t("Where videos come from and where posts go.") : t("Where posts go."), () => (
					<>
						{owner ? <YoutubeChannels /> : null}
						<TelegramChannels />
					</>
				)),
				...item("services", t("Services"), t("What agents make voices, pictures and 3D models with."), () => <AgentServices />, owner),
				...item("programs", t("API and MCP"), t("Other programs that work with issues, and the keys of agents."), () => <ProgramsSettings />, owner),
			],
		},
	].filter(section => section.items.length);
}

/** Addresses from before: the tray app and old messages lead there. */
const moved: Record<string, string> = {agents: "team", telegram: "channels", labels: "statuses"};

export function SettingsPage() {
	const {me} = useSession();
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const asked = useSearchParams().get("tab") ?? "";
	const sections = sectionsFor({owner: ws.isOwner, selfHosted: Boolean(me.selfHosted), admin: Boolean(me.admin)});
	const items = sections.flatMap(section => section.items);
	const current = items.find(item => item.id === (moved[asked] ?? asked)) ?? items[0];
	const address = (tab: string) => `/w/${ws.slug}/settings?tab=${tab}`;
	const page = useRef<HTMLDivElement>(null);
	const shown = useRef(current.id);
	// Another page is read from its title, however far the one before was scrolled.
	useEffect(() => {
		if (shown.current === current.id) return;
		shown.current = current.id;
		if (page.current && page.current.getBoundingClientRect().top < 0) page.current.scrollIntoView();
	}, [current.id]);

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
			<AtmosphereMerge className={own.root}>
				<div className={own.layout}>
					<div className={own.phoneMenu}>
						<label className={styles.srOnly} htmlFor={`${id}-page`}>{t("Settings page")}</label>
						<NativeSelect id={`${id}-page`} value={current.id} onChange={event => router.push(address(event.target.value))}>
							{sections.map(section => (
								<NativeSelectOptGroup key={section.title} label={section.title}>
									{section.items.map(item => (
										<NativeSelectOption key={item.id} value={item.id}>{item.name}</NativeSelectOption>
									))}
								</NativeSelectOptGroup>
							))}
						</NativeSelect>
					</div>
					<Menu sections={sections} current={current.id} address={address} />
					<div {...atmosphereDropGroupProps(36)} ref={page} className={own.page}>
						<header {...atmosphereDropProps()} className={own.head}>
							<h2 key={current.id} className={styles.h2}>{current.name}</h2>
							<p key={`${current.id} about`} className={styles.muted}>{current.about}</p>
						</header>
						<div key={current.id} className={own.body}>{current.page()}</div>
					</div>
				</div>
			</AtmosphereMerge>
		</>
	);
}

/** Plain lines and one drop: it flows to the line that has been chosen. A group of its own, so that scrolling does not shake it. */
function Menu({sections, current, address}: {sections: Section[]; current: string; address: (tab: string) => string}) {
	const nav = useRef<HTMLElement>(null);
	const [place, setPlace] = useState<{top: number; height: number} | null>(null);
	useLayoutEffect(() => {
		const root = nav.current;
		if (!root) return;
		// Also when a line wraps in a narrower menu, and when the menu comes instead of the list for a phone.
		const observer = new ResizeObserver(() => {
			const line = root.querySelector<HTMLElement>("[aria-current]");
			if (!line?.offsetHeight) return setPlace(null);
			setPlace({top: line.getBoundingClientRect().top - root.getBoundingClientRect().top, height: line.offsetHeight});
		});
		observer.observe(root);
		return () => observer.disconnect();
	}, [current]);
	return (
		<nav {...atmosphereDropGroupProps(26)} ref={nav} className={own.menu} aria-label={t("Settings")}>
			{place ? <span {...atmosphereDropProps("yellow")} className={own.here} style={place} aria-hidden="true" /> : null}
			{sections.map(section => (
				<div key={section.title}>
					<h3>{section.title}</h3>
					<ul>
						{section.items.map(item => (
							<li key={item.id}>
								<Link href={address(item.id)} aria-current={item.id === current ? "page" : undefined}>{item.name}</Link>
							</li>
						))}
					</ul>
				</div>
			))}
		</nav>
	);
}
