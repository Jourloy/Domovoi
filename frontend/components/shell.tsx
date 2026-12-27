"use client";

import {
	ActivityIcon,
	ArchiveIcon,
	BoxIcon,
	CheckIcon,
	ChevronsUpDownIcon,
	DownloadIcon,
	ClapperboardIcon,
	ContactRoundIcon,
	FolderKanbanIcon,
	GaugeIcon,
	GitBranchIcon,
	HammerIcon,
	HandshakeIcon,
	ImageIcon,
	InboxIcon,
	ListTodoIcon,
	LogOutIcon,
	MessagesSquareIcon,
	NewspaperIcon,
	PanelLeftIcon,
	PinIcon,
	RepeatIcon,
	RocketIcon,
	SearchCheckIcon,
	SendIcon,
	SettingsIcon,
} from "lucide-react";
import {useCallback, useEffect, useState, type ReactNode} from "react";
import {AtmosphereCast, atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Collapsible, CollapsibleContent} from "@jourloy/00/ui/collapsible";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuLinkItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@jourloy/00/cast/dropdown-menu";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
	useSidebar,
} from "@jourloy/00/ui/sidebar";
import {toast} from "@jourloy/00/ui/toast";
import {Link, usePathname} from "@/components/navigation";
import {api, errorText, followChanges, type Project, type WaitingCounts} from "@/lib/api";
import {isReady} from "@/lib/builds";
import {PRODUCT_NAME} from "@/lib/format";
import {t} from "@/lib/language";
import {projectChannels} from "@/lib/posts";
import {menuOrder, showProjectSections} from "@/lib/routes";
import {CreateIssueProvider, announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {DownloadDialog} from "./download-dialog";
import {ProductMark} from "./icons";
import {LabelMark} from "./label";
import {ServerUpdateNotice} from "./server-update";
import {useSession} from "./session";
import {useTelegram} from "./telegram-channels";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";

/** How many issues of each project wait for the viewer or are finished and not seen, read again after every change. */
function useWaiting(slug: string) {
	const [waiting, setWaiting] = useState<WaitingCounts>({projects: {}});
	const [changes, setChanges] = useState(0);
	useIssuesChanged(useCallback(() => setChanges(value => value + 1), []));
	useEffect(() => {
		let stale = false;
		api.waiting(slug).then(
			counts => {
				if (!stale) setWaiting(counts);
			},
			() => {} // The numbers stay as they were until the next change.
		);
		return () => {
			stale = true;
		};
	}, [slug, changes]);
	return waiting;
}

const waitsLabel = (n: number) => t("Waiting for you: {n} issue|Waiting for you: {n} issues", {n});

function Waits({n}: {n: number}) {
	return n ? (
		<span className={styles.menuWaits} role="img" aria-label={waitsLabel(n)} title={waitsLabel(n)}>
			{n > 9 ? "9+" : n}
		</span>
	) : null;
}

function Menu() {
	const pathname = usePathname();
	const {me, signOut} = useSession();
	const ws = useWorkspace();
	const {isMobile, setOpenMobile, open, toggleSidebar} = useSidebar();
	const signOutLabel = t("Sign out · {name}", {name: me.user.name});
	const [downloading, setDownloading] = useState(false);
	const base = `/w/${ws.slug}`;
	const close = () => {
		if (isMobile) setOpenMobile(false);
	};
	const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

	const waiting = useWaiting(ws.slug);
	const {setup: telegram} = useTelegram();
	const pinned = ws.pinned ?? [];
	const pin = (id: string, value: boolean) =>
		ws.pinProject(id, value).catch(cause =>
			toast.add({
				title: errorText(cause, value ? t("Could not pin the project. Try again.") : t("Could not unpin the project. Try again.")),
				type: "error",
			})
		);
	const isActiveProject = (project: Project) => project.state !== "completed" && project.state !== "canceled";
	const projects = menuOrder(ws.projects.filter(isActiveProject), pinned);

	const main = [
		{href: `${base}/my`, label: t("My issues"), icon: InboxIcon, isActive: active(`${base}/my`)},
		{href: `${base}/issues`, label: t("Issues"), icon: ListTodoIcon, isActive: active(`${base}/issues`)},
		{href: `${base}/now`, label: t("Now"), icon: ActivityIcon, isActive: active(`${base}/now`)},
		{href: `${base}/recurring`, label: t("Recurring"), icon: RepeatIcon, isActive: active(`${base}/recurring`)},
		{href: `${base}/analysis`, label: t("Analysis"), icon: SearchCheckIcon, isActive: active(`${base}/analysis`)},
		{href: `${base}/measurements`, label: t("Measurements"), icon: GaugeIcon, isActive: active(`${base}/measurements`)},
		{href: `${base}/projects`, label: t("Projects"), icon: FolderKanbanIcon, isActive: active(`${base}/projects`) && !ws.pageProject},
		{href: `${base}/archive`, label: t("Archive"), icon: ArchiveIcon, isActive: active(`${base}/archive`)},
	];
	const sections = [
		{path: "videos", label: t("Videos"), icon: ClapperboardIcon, detail: "video"},
		{path: "posts", label: t("Posts"), icon: SendIcon, telegram: true},
		{path: "articles", label: t("Articles"), icon: NewspaperIcon, detail: "article"},
		{path: "references", label: t("References"), icon: ImageIcon, detail: "reference"},
		{path: "models", label: t("3D models"), icon: BoxIcon, detail: "model"},
		{path: "branches", label: t("Branches"), icon: GitBranchIcon, branches: true},
		{path: "test-builds", label: t("Test builds"), icon: HammerIcon, builds: true},
		{path: "shipments", label: t("Releases"), icon: RocketIcon, ships: true},
		{path: "deals", label: t("Deals"), icon: HandshakeIcon, detail: "deal"},
		{path: "contacts", label: t("Contacts"), icon: ContactRoundIcon},
		{path: "conversations", label: t("Conversations"), icon: MessagesSquareIcon},
	];

	// The colour under the open page glides from row to row.
	const chosen = (isActive: boolean) => atmosphereCastProps(isActive && "foil", {name: "open", plain: true, radius: 8});

	// The sidebar hides nested lists in icon mode. Keep the sections reachable as icons with tooltips.
	const compact = !open && !isMobile;
	const SectionMenu = compact ? SidebarMenu : SidebarMenuSub;
	const SectionButton = compact ? SidebarMenuButton : SidebarMenuSubButton;
	const projectItem = (project: Project) => {
		const href = `${base}/projects/${project.id}`;
		const selected = ws.pageProject?.id === project.id && showProjectSections(project);
		const ready = isReady(project, ws.viewer.id);
		const waits = waiting.projects[project.id] ?? 0;
		const done = waiting.done?.[project.id] ?? 0;
		const doneLabel = t("Done, not seen: {n} issue|Done, not seen: {n} issues", {n: done});
		const tooltip = [project.name, ready && t("ready"), waits > 0 && waitsLabel(waits), done > 0 && doneLabel].filter(Boolean).join(" · ");
		const isPinned = pinned.includes(project.id);
		const pinLabel = isPinned ? t("Unpin project “{name}”", {name: project.name}) : t("Pin project “{name}”", {name: project.name});
		return (
			<SidebarMenuItem key={project.id} className={compact ? undefined : styles.menuProject}>
				<SidebarMenuButton size="sm" tooltip={tooltip} isActive={active(href)} {...chosen(active(href))} render={<Link href={href} onClick={close} />}>
					<LabelMark color={project.color} icon={project.icon} place="menu" />
					<span className={styles.menuText}>{project.name}</span>
					{ready ? (
						<span className={styles.menuReady} role="img" aria-label={t("Project is ready")} title={t("Project is ready")}>
							<CheckIcon aria-hidden="true" strokeWidth={2.5} />
						</span>
					) : null}
					<Waits n={waits} />
					{done ? (
						<span className={styles.menuDone} role="img" aria-label={doneLabel} title={doneLabel}>
							{done > 9 ? "9+" : done}
						</span>
					) : null}
				</SidebarMenuButton>
				{isActiveProject(project) ? (
					<SidebarMenuAction
						showOnHover={!isPinned}
						aria-label={pinLabel}
						title={pinLabel}
						onClick={() => void pin(project.id, !isPinned)}
					>
						<PinIcon aria-hidden="true" strokeWidth={1.5} fill={isPinned ? "currentColor" : "none"} />
					</SidebarMenuAction>
				) : null}
				<Collapsible open={selected}>
					<CollapsibleContent inert={!selected}>
						<SectionMenu>
							{sections.map(item => {
								// Posts need a channel of the project to go to.
								if (item.telegram && !projectChannels(telegram, project.id).length) return null;
								if (item.ships && !project.ships && !active(`${base}/${item.path}`)) return null;
								if (item.builds && !project.testBuilds && !active(`${base}/${item.path}`)) return null;
								if (item.branches && !project.branches && !active(`${base}/${item.path}`)) return null;
								const path = `${base}/${item.path}`;
								const isActive = active(path) || Boolean(item.detail && active(`${base}/${item.detail}`));
								const waits = waiting.sections?.[project.id]?.[item.path] ?? 0;
								return (
									<SidebarMenuSubItem key={item.path}>
										<SectionButton
											size="sm"
											tooltip={compact ? [item.label, waits > 0 && waitsLabel(waits)].filter(Boolean).join(" · ") : undefined}
											isActive={selected && isActive}
											{...chosen(selected && isActive)}
											render={<Link href={`${path}?project=${project.id}`} onClick={close} />}
										>
											<item.icon aria-hidden="true" strokeWidth={1.5} />
											<span className={styles.menuText}>{item.label}</span>
											<Waits n={waits} />
										</SectionButton>
									</SidebarMenuSubItem>
								);
							})}
						</SectionMenu>
					</CollapsibleContent>
				</Collapsible>
			</SidebarMenuItem>
		);
	};

	return (
		<>
			<Sidebar variant="frame" tone="paper" className={styles.menu} collapsible="icon" mobileTitle={ws.workspace.name} mobileDescription={PRODUCT_NAME}>
				<SidebarHeader>
					<SidebarMenu>
						<SidebarMenuItem>
							<DropdownMenu>
								<DropdownMenuTrigger
									render={<SidebarMenuButton size="lg" tooltip={ws.workspace.name} className={styles.menuWorkspace} />}
									aria-label={t("Workspace menu, “{name}”", {name: ws.workspace.name})}
								>
									<ProductMark size={16} />
									<span className={styles.menuText}>{ws.workspace.name}</span>
									<ChevronsUpDownIcon aria-hidden="true" strokeWidth={1.5} className={styles.menuChevron} />
								</DropdownMenuTrigger>
								<DropdownMenuContent>
									<DropdownMenuGroup>
										<DropdownMenuLabel>{t("Workspaces")}</DropdownMenuLabel>
										{me.workspaces.map(item => (
											<DropdownMenuLinkItem
												key={item.id}
												render={<Link href={`/w/${item.slug}`} onClick={close} />}
												aria-current={item.slug === ws.slug ? "page" : undefined}
											>
												{item.name}
											</DropdownMenuLinkItem>
										))}
									</DropdownMenuGroup>
									<DropdownMenuSeparator />
									<DropdownMenuLinkItem render={<Link href="/onboarding?new=1" onClick={close} />}>
										{t("Create workspace")}
									</DropdownMenuLinkItem>
									{isMobile ? null : (
										<DropdownMenuItem onClick={toggleSidebar} aria-keyshortcuts="Control+B Meta+B">
											<PanelLeftIcon aria-hidden="true" strokeWidth={1.5} />
											{open ? t("Collapse menu") : t("Expand menu")}
										</DropdownMenuItem>
									)}
								</DropdownMenuContent>
							</DropdownMenu>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarHeader>
				<SidebarContent>
					<AtmosphereCast className={styles.menuCast}>
						<nav aria-label={t("Workspace sections")}>
							<SidebarGroup>
								<SidebarGroupContent>
									<SidebarMenu>
										{main.map(item => (
											<SidebarMenuItem key={item.href}>
												<SidebarMenuButton
													size="sm"
													tooltip={item.label}
													isActive={item.isActive}
													{...chosen(item.isActive)}
													render={<Link href={item.href} onClick={close} aria-current={item.isActive ? "page" : undefined} />}
												>
													<item.icon aria-hidden="true" strokeWidth={1.5} />
													<span className={styles.menuText}>{item.label}</span>
												</SidebarMenuButton>
											</SidebarMenuItem>
										))}
										{ws.pageProject && !isActiveProject(ws.pageProject) ? projectItem(ws.pageProject) : null}
									</SidebarMenu>
								</SidebarGroupContent>
							</SidebarGroup>
							{projects.length === 0 ? null : (
								<SidebarGroup>
									<SidebarGroupLabel className={styles.menuLabel}>{t("Active projects")}</SidebarGroupLabel>
									<SidebarGroupContent>
										<SidebarMenu>{projects.map(projectItem)}</SidebarMenu>
									</SidebarGroupContent>
								</SidebarGroup>
							)}
						</nav>
					</AtmosphereCast>
				</SidebarContent>
				<SidebarFooter>
					<SidebarMenu className={compact ? undefined : styles.menuActions}>
						<SidebarMenuItem>
							<SidebarMenuButton
								size="sm"
								tooltip={t("Settings")}
								aria-label={t("Settings")}
								title={compact ? undefined : t("Settings")}
								isActive={active(`${base}/settings`) || active(`${base}/stats`)}
								render={<Link href={`${base}/settings`} onClick={close} />}
							>
								<SettingsIcon aria-hidden="true" strokeWidth={1.5} />
							</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton
								size="sm"
								tooltip={t("Download the app")}
								aria-label={t("Download the app")}
								title={compact ? undefined : t("Download the app")}
								onClick={() => {
									close();
									setDownloading(true);
								}}
							>
								<DownloadIcon aria-hidden="true" strokeWidth={1.5} />
							</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton
								size="sm"
								tooltip={signOutLabel}
								aria-label={signOutLabel}
								title={compact ? undefined : signOutLabel}
								onClick={() => void signOut()}
							>
								<LogOutIcon aria-hidden="true" strokeWidth={1.5} />
							</SidebarMenuButton>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarFooter>
				<SidebarRail aria-label={t("Toggle sidebar")} title={t("Toggle sidebar")} />
			</Sidebar>
			{/* Outside the menu: on phones the menu is a sheet that closes and unmounts before the dialog opens. */}
			<DownloadDialog open={downloading} onClose={() => setDownloading(false)} />
		</>
	);
}

export function AppShell({children}: {children: ReactNode}) {
	const {slug, reload, projects, pageProject, viewer} = useWorkspace();
	// What agents and teammates change shows on the open page at once.
	useEffect(() => followChanges(slug, announceIssuesChanged, () => void reload().catch(() => {})), [slug, reload]);
	// The menu marks a project once agents finish it. Without one in the works there is nothing to read again.
	const waiting = projects.some(item => (item.build && item.build.stage !== "done") || isReady(item, viewer.id));
	useIssuesChanged(
		useCallback(() => {
			if (waiting) reload().catch(() => {});
		}, [waiting, reload])
	);
	const opened = pageProject && isReady(pageProject, viewer.id) ? pageProject.build?.identifier : undefined;
	useEffect(() => {
		if (!opened) return;
		const see = () => {
			// The page may have been left open in a background tab: nobody has looked at it yet.
			if (document.visibilityState === "visible") api.seeBuild(slug, opened).then(reload).catch(() => {});
		};
		see();
		document.addEventListener("visibilitychange", see);
		return () => document.removeEventListener("visibilitychange", see);
	}, [slug, opened, reload]);
	return (
		<CreateIssueProvider>
			<SidebarProvider cookieName="domovoi_menu_state">
				<Menu />
				<SidebarInset className={styles.inset} render={<div />}>
					<header className={styles.bar}>
						<SidebarTrigger aria-label={t("Toggle sidebar")} />
						<span className={styles.mobileBrand}>
							<ProductMark size={24} />
							Domovoi
						</span>
					</header>
					<ServerUpdateNotice />
					<AtmosphereCast className={styles.cast}>
						<main className={styles.content} data-a00-enter="none">
							{children}
						</main>
					</AtmosphereCast>
				</SidebarInset>
			</SidebarProvider>
		</CreateIssueProvider>
	);
}
