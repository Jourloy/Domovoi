"use client";

import {type FocusEvent, type MouseEvent, type ReactNode, useState} from "react";
import {cn} from "../../utils";
import {SidebarDock, type SidebarDivider} from "../SidebarDock";
import {SidebarMobileNav} from "../SidebarMobileNav";
import {
	defaultSidebarLabels,
	type SidebarBehavior,
	type SidebarBrand,
	type SidebarLabels,
	type SidebarLinkComponent,
	type SidebarNavItem,
	type SidebarNavSection,
	type SidebarShellClassNames,
} from "../sidebar-navigation";

export type SidebarShellProps = {
	children: ReactNode;
	homeItem: SidebarNavItem;
	navigation: SidebarNavSection[];
	actions?: SidebarNavItem[];
	mode: string;
	dockBehavior?: SidebarBehavior;
	utilities?: ReactNode;
	brand?: SidebarBrand;
	pathname: string | null;
	labels?: Partial<SidebarLabels>;
	divider?: SidebarDivider;
	linkComponent?: SidebarLinkComponent;
	dockClassName?: string;
	mobileNavClassName?: string;
	mobileNavItemClassName?: string;
	className?: string;
	mainClassName?: string;
	contentClassName?: string;
	classNames?: SidebarShellClassNames;
	watermark?: "always" | "expanded-only" | "none";
	labelBehavior?: "animated" | "static";
	homeItemInNav?: boolean;
	utilitiesPlacement?: "header" | "footer";
	exactMatchPaths?: string[];
	renderBadges?: boolean;
	remountOnPathChange?: boolean;
};

export function SidebarShell({
	children,
	homeItem,
	navigation,
	actions = [],
	mode,
	dockBehavior = "collapsible",
	utilities,
	brand,
	pathname,
	labels: labelsOverride,
	divider,
	linkComponent,
	dockClassName,
	mobileNavClassName,
	mobileNavItemClassName,
	className,
	mainClassName,
	contentClassName,
	classNames,
	watermark,
	labelBehavior,
	homeItemInNav,
	utilitiesPlacement,
	exactMatchPaths,
	renderBadges,
	remountOnPathChange = true,
}: SidebarShellProps) {
	const labels = {...defaultSidebarLabels, ...labelsOverride};
	const shellContentProps = {
		pathname,
		homeItem,
		navigation,
		actions,
		mode,
		dockBehavior,
		utilities,
		brand,
		labels,
		divider,
		linkComponent,
		dockClassName,
		mobileNavClassName,
		mobileNavItemClassName,
		className,
		mainClassName,
		contentClassName,
		classNames,
		watermark,
		labelBehavior,
		homeItemInNav,
		utilitiesPlacement,
		exactMatchPaths,
		renderBadges,
	};

	return remountOnPathChange ? (
		<SidebarShellContent {...shellContentProps} key={pathname}>
			{children}
		</SidebarShellContent>
	) : (
		<SidebarShellContent {...shellContentProps}>{children}</SidebarShellContent>
	);
}

function SidebarShellContent({
	children,
	homeItem,
	navigation,
	actions = [],
	mode,
	dockBehavior = "collapsible",
	utilities,
	brand,
	labels,
	divider,
	dockClassName,
	mobileNavClassName,
	mobileNavItemClassName,
	className,
	mainClassName,
	contentClassName,
	classNames,
	pathname,
	linkComponent,
	watermark,
	labelBehavior,
	homeItemInNav,
	utilitiesPlacement,
	exactMatchPaths,
	renderBadges,
}: SidebarShellProps & {pathname: string | null; labels: SidebarLabels}) {
	const [isPinnedOpen, setIsPinnedOpen] = useState(false);
	const [isHoverOpen, setIsHoverOpen] = useState(false);
	const isCollapsibleDock = dockBehavior === "collapsible";
	const isDockExpanded = !isCollapsibleDock || isPinnedOpen || isHoverOpen;
	const shellBrand: SidebarBrand = brand ?? {
		title: labels.brandTitle,
		sigil: labels.brandSigil,
		href: homeItem.href,
		ariaLabel: labels.brandAriaLabel,
	};

	const handleDockBlur = (event: FocusEvent<HTMLElement>) => {
		if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
			return;
		setIsHoverOpen(false);
	};

	const handleDockMouseEnter = (event: MouseEvent<HTMLElement>) => {
		if (event.target instanceof HTMLElement && event.target.closest(".sidebar-dock__toggle")) return;
		setIsHoverOpen(true);
	};

	const handleToggleDockPinned = () => {
		if (isPinnedOpen) {
			setIsPinnedOpen(false);
			setIsHoverOpen(false);
			return;
		}

		setIsPinnedOpen(true);
	};

	return (
		<div
			className={cn(
				"sidebar-shell flex min-h-[100dvh] bg-slate-50 text-slate-900",
				className,
				classNames?.root
			)}
			data-mode={mode}
			data-dock-behavior={dockBehavior}
			data-dock-expanded={isDockExpanded ? "true" : "false"}
			data-dock-pinned={isPinnedOpen ? "true" : "false"}
		>
			<SidebarDock
				homeItem={homeItem}
				navigation={navigation}
				actions={actions}
				utilities={utilities}
				brand={shellBrand}
				pathname={pathname}
				divider={divider}
				className={dockClassName}
				collapsible={isCollapsibleDock}
				expanded={isDockExpanded}
				pinned={isPinnedOpen}
				linkComponent={linkComponent}
				labels={labels}
				watermark={watermark}
				labelBehavior={labelBehavior}
				homeItemInNav={homeItemInNav}
				utilitiesPlacement={utilitiesPlacement}
				exactMatchPaths={exactMatchPaths}
				renderBadges={renderBadges}
				onMouseEnter={handleDockMouseEnter}
				onMouseLeave={() => setIsHoverOpen(false)}
				onFocusCapture={() => setIsHoverOpen(true)}
				onBlurCapture={handleDockBlur}
				onTogglePinned={handleToggleDockPinned}
				classNames={classNames?.dock}
			/>
			<SidebarMobileNav
				homeItem={homeItem}
				navigation={navigation}
				actions={actions}
				utilities={utilities}
				pathname={pathname}
				labels={labels}
				linkComponent={linkComponent}
				exactMatchPaths={exactMatchPaths}
				className={mobileNavClassName}
				itemClassName={mobileNavItemClassName}
				classNames={classNames?.mobileNav}
			/>
			<div
				className={cn(
					"sidebar-shell__main flex-1 min-w-0 w-full px-5 lg:pb-0",
					utilities ? "pb-[10rem]" : "pb-[6.25rem]",
					mainClassName,
					classNames?.main,
					contentClassName,
					classNames?.content
				)}
			>
				{children}
			</div>
		</div>
	);
}
