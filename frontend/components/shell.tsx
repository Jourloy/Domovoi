"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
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
	HammerIcon,
	ImageIcon,
	InboxIcon,
	ListTodoIcon,
	LogOutIcon,
	MessagesSquareIcon,
	PanelLeftIcon,
	PinIcon,
	RepeatIcon,
	RocketIcon,
	SearchCheckIcon,
	SendIcon,
	SettingsIcon,
} from "lucide-react";
import {useCallback, useEffect, useState, type ReactNode} from "react";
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
} from "@jourloy/00/ui/dropdown-menu";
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
import {api, errorText, followChanges, type Project} from "@/lib/api";
import {isReady} from "@/lib/builds";
import {PRODUCT_NAME, count} from "@/lib/format";
import {projectChannels} from "@/lib/posts";
import {menuOrder, showProjectSections} from "@/lib/routes";
import {CreateIssueProvider, announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {DownloadDialog} from "./download-dialog";
import {ProductMark} from "./icons";
import {LabelMark} from "./label";
import {PixelBackdrop} from "./pixel-backdrop";
import {ServerUpdateNotice} from "./server-update";
import {useSession} from "./session";
import {useTelegram} from "./telegram-channels";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";

/** How many issues of each project wait for the viewer or are finished and not seen, read again after every change. */
function useWaiting(slug: string) {
	const [waiting, setWaiting] = useState<{projects: Record<string, number>; done?: Record<string, number>}>({projects: {}});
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

function Menu() {
	const pathname = usePathname();
	const {me, signOut} = useSession();
	const ws = useWorkspace();
	const {isMobile, setOpenMobile, open, toggleSidebar} = useSidebar();
	const signOutLabel = `Sign out · ${me.user.name}`;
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
				title: errorText(cause, `Could not ${value ? "pin" : "unpin"} the project. Try again.`),
				type: "error",
			})
		);
	const isActiveProject = (project: Project) => project.state !== "completed" && project.state !== "canceled";
	const projects = menuOrder(ws.projects.filter(isActiveProject), pinned);

	const main = [
		{href: `${base}/my`, label: "My issues", icon: InboxIcon, isActive: active(`${base}/my`)},
		{href: `${base}/issues`, label: "Issues", icon: ListTodoIcon, isActive: active(`${base}/issues`)},
		{href: `${base}/now`, label: "Now", icon: ActivityIcon, isActive: active(`${base}/now`)},
		{href: `${base}/recurring`, label: "Recurring", icon: RepeatIcon, isActive: active(`${base}/recurring`)},
		{href: `${base}/analysis`, label: "Analysis", icon: SearchCheckIcon, isActive: active(`${base}/analysis`)},
		{href: `${base}/measurements`, label: "Measurements", icon: GaugeIcon, isActive: active(`${base}/measurements`)},
		{href: `${base}/projects`, label: "Projects", icon: FolderKanbanIcon, isActive: active(`${base}/projects`) && !ws.pageProject},
		{href: `${base}/archive`, label: "Archive", icon: ArchiveIcon, isActive: active(`${base}/archive`)},
	];
	const sections = [
		{path: "videos", label: "Videos", icon: ClapperboardIcon, detail: "video"},
		{path: "posts", label: "Posts", icon: SendIcon, telegram: true},
		{path: "references", label: "References", icon: ImageIcon, detail: "reference"},
		{path: "models", label: "3D models", icon: BoxIcon, detail: "model"},
		{path: "test-builds", label: "Test builds", icon: HammerIcon, builds: true},
		{path: "shipments", label: "Releases", icon: RocketIcon, ships: true},
		{path: "contacts", label: "Contacts", icon: ContactRoundIcon},
		{path: "conversations", label: "Conversations", icon: MessagesSquareIcon},
	];

	// The sidebar hides nested lists in icon mode. Keep the sections reachable as icons with tooltips.
	const compact = !open && !isMobile;
	const SectionMenu = compact ? SidebarMenu : SidebarMenuSub;
	const SectionButton = compact ? SidebarMenuButton : SidebarMenuSubButton;
	const projectItem = (project: Project) => {
		const href = `${base}/projects/${project.id}`;
		const selected = ws.pageProject?.id === project.id && showProjectSections(project);
		const ready = isReady(project, ws.viewer.id);
		const waits = waiting.projects[project.id] ?? 0;
		const waitsLabel = `Waiting for you: ${count(waits, ["issue", "issues"])}`;
		const done = waiting.done?.[project.id] ?? 0;
		const doneLabel = `Done, not seen: ${count(done, ["issue", "issues"])}`;
		const tooltip = [project.name, ready && "ready", waits > 0 && waitsLabel, done > 0 && doneLabel].filter(Boolean).join(" · ");
		const isPinned = pinned.includes(project.id);
		const pinLabel = `${isPinned ? "Unpin" : "Pin"} project “${project.name}”`;
		return (
			<SidebarMenuItem key={project.id} className={compact ? undefined : styles.menuProject}>
				<SidebarMenuButton size="sm" tooltip={tooltip} isActive={active(href)} render={<Link href={href} onClick={close} />}>
					<LabelMark color={project.color} icon={project.icon} place="menu" />
					<span className={styles.menuText}>{project.name}</span>
					{ready ? (
						<span className={styles.menuReady} role="img" aria-label="Project is ready" title="Project is ready">
							<CheckIcon aria-hidden="true" strokeWidth={2.5} />
						</span>
					) : null}
					{waits ? (
						<span className={styles.menuWaits} role="img" aria-label={waitsLabel} title={waitsLabel}>
							{waits > 9 ? "9+" : waits}
						</span>
					) : null}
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
								const path = `${base}/${item.path}`;
								const isActive = active(path) || Boolean(item.detail && active(`${base}/${item.detail}`));
								return (
									<SidebarMenuSubItem key={item.path}>
										<SectionButton
											size="sm"
											tooltip={compact ? item.label : undefined}
											isActive={selected && isActive}
											render={<Link href={`${path}?project=${project.id}`} onClick={close} />}
										>
											<item.icon aria-hidden="true" strokeWidth={1.5} />
											<span className={styles.menuText}>{item.label}</span>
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
									aria-label={`Workspace menu, “${ws.workspace.name}”`}
								>
									<ProductMark size={16} />
									<span className={styles.menuText}>{ws.workspace.name}</span>
									<ChevronsUpDownIcon aria-hidden="true" strokeWidth={1.5} className={styles.menuChevron} />
								</DropdownMenuTrigger>
								<DropdownMenuContent>
									<DropdownMenuGroup>
										<DropdownMenuLabel>Workspaces</DropdownMenuLabel>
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
										Create workspace
									</DropdownMenuLinkItem>
									{isMobile ? null : (
										<DropdownMenuItem onClick={toggleSidebar} aria-keyshortcuts="Control+B Meta+B">
											<PanelLeftIcon aria-hidden="true" strokeWidth={1.5} />
											{open ? "Collapse menu" : "Expand menu"}
										</DropdownMenuItem>
									)}
								</DropdownMenuContent>
							</DropdownMenu>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarHeader>
				<SidebarContent>
					<nav aria-label="Workspace sections">
						<SidebarGroup>
							<SidebarGroupContent>
								<SidebarMenu>
									{main.map(item => (
										<SidebarMenuItem key={item.href}>
											<SidebarMenuButton
												size="sm"
												tooltip={item.label}
												isActive={item.isActive}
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
								<SidebarGroupLabel className={styles.menuLabel}>Active projects</SidebarGroupLabel>
								<SidebarGroupContent>
									<SidebarMenu>{projects.map(projectItem)}</SidebarMenu>
								</SidebarGroupContent>
							</SidebarGroup>
						)}
					</nav>
				</SidebarContent>
				<SidebarFooter>
					<SidebarMenu className={compact ? undefined : styles.menuActions}>
						<SidebarMenuItem>
							<SidebarMenuButton
								size="sm"
								tooltip="Settings"
								aria-label="Settings"
								title={compact ? undefined : "Settings"}
								isActive={active(`${base}/settings`) || active(`${base}/stats`)}
								render={<Link href={`${base}/settings`} onClick={close} />}
							>
								<SettingsIcon aria-hidden="true" strokeWidth={1.5} />
							</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton
								size="sm"
								tooltip="Download the app"
								aria-label="Download the app"
								title={compact ? undefined : "Download the app"}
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
				<SidebarRail aria-label="Toggle sidebar" title="Toggle sidebar" />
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
					<PixelBackdrop />
					<header className={styles.bar}>
						<SidebarTrigger aria-label="Toggle sidebar" />
						<span className={styles.mobileBrand}>
							<ProductMark size={24} />
							{PRODUCT_NAME}
						</span>
					</header>
					<ServerUpdateNotice />
					<main className={styles.content} data-a00-enter="none">
						{children}
					</main>
				</SidebarInset>
			</SidebarProvider>
		</CreateIssueProvider>
	);
}
