import type {ComponentType, FocusEventHandler, MouseEventHandler, ReactNode} from "react";
import Link from "next/link";
import {ChevronRight, PanelLeftClose, PanelLeftOpen} from "lucide-react";
import {cn} from "../../utils";
import {
	defaultSidebarLabels,
	type SidebarBrand,
	type SidebarDockClassNames,
	type SidebarItemContext,
	type SidebarLabels,
	type SidebarLinkComponent,
	type SidebarNavItem,
	type SidebarNavSection,
	isSidebarNavItemActive,
	isSidebarNavItemTreeActive,
	isSidebarSectionActive,
} from "../sidebar-navigation";

/**
 * Marks the top-level items of the dock, collapsed or expanded, as landing places of the exit of
 * `AtmosphereStatusScreen` (it flies its letters to the elements that carry this attribute). The attribute
 * changes nothing in look or behaviour.
 */
const NAV_TARGET = {"data-a00-nav-target": ""} as const;

/**
 * The `data-slot` of the shell `<aside>`. It tells the pixel icon (`AtmosphereIcon`, `motion="auto"`) that everything inside is a menu:
 * only the top-level rows carry `data-a00-nav-target`, the nested rows and the rows of the flyout carry nothing, so an icon in them
 * autoplayed on load and on every opening of the flyout. The icon waits for hover and focus here, like the rest of a menu. The
 * stylesheet of the icon (atmosphere-icon.module.css) lists this value; keep the two in step.
 */
const DOCK_SLOT = "sidebar-dock";

export type SidebarDividerProps = {
	className?: string;
	variant?: "a" | "b";
};

export type SidebarDivider = ComponentType<SidebarDividerProps>;

export type SidebarDockProps = {
	homeItem: SidebarNavItem;
	navigation: SidebarNavSection[];
	actions: SidebarNavItem[];
	utilities?: ReactNode;
	brand: SidebarBrand;
	pathname: string | null;
	collapsible?: boolean;
	expanded?: boolean;
	pinned?: boolean;
	onMouseEnter?: MouseEventHandler<HTMLElement>;
	onMouseLeave?: MouseEventHandler<HTMLElement>;
	onFocusCapture?: FocusEventHandler<HTMLElement>;
	onBlurCapture?: FocusEventHandler<HTMLElement>;
	onTogglePinned?: () => void;
	divider?: SidebarDivider;
	labels?: Partial<SidebarLabels>;
	linkComponent?: SidebarLinkComponent;
	className?: string;
	classNames?: SidebarDockClassNames;
	watermark?: "always" | "expanded-only" | "none";
	labelBehavior?: "animated" | "static";
	homeItemInNav?: boolean;
	utilitiesPlacement?: "header" | "footer";
	exactMatchPaths?: string[];
	renderBadges?: boolean;
};

export function SidebarDock({
	homeItem,
	navigation,
	actions,
	utilities,
	brand,
	pathname,
	collapsible = false,
	expanded = true,
	pinned = false,
	onMouseEnter,
	onMouseLeave,
	onFocusCapture,
	onBlurCapture,
	onTogglePinned,
	divider: Divider,
	labels: labelsOverride,
	linkComponent: LinkComponent = Link,
	className,
	classNames,
	watermark = "always",
	labelBehavior = "animated",
	homeItemInNav = false,
	utilitiesPlacement = "header",
	exactMatchPaths = ["/app", "/admin"],
	renderBadges = false,
}: SidebarDockProps) {
	const labels = {...defaultSidebarLabels, ...labelsOverride};
	const ToggleIcon = pinned ? PanelLeftClose : PanelLeftOpen;
	const toggleLabel = pinned ? labels.collapse : labels.pin;

	const renderDivider = (variant: SidebarDividerProps["variant"]) =>
		Divider ? (
			<Divider
				className={classNames?.divider ? cn(classNames.divider) : undefined}
				variant={variant}
			/>
		) : (
			<div className={classNames?.divider ? cn(classNames.divider) : undefined} />
		);

	const renderRecordLink = (item: SidebarNavItem, nested = false, inFlyout = false) => {
		const itemActive = isSidebarNavItemTreeActive(pathname, item, exactMatchPaths);
		const selfActive = isSidebarNavItemActive(pathname, item.href, item.exact, exactMatchPaths);
		const ItemIcon = item.icon;
		const itemContext: SidebarItemContext = {
			nested,
			inFlyout,
			active: selfActive,
			treeActive: itemActive,
			disabled: Boolean(item.disabled),
			expanded,
			utility: false,
		};
		const recordItemClassName = resolveSidebarSlotClass(classNames?.recordItem, itemContext);
		const recordLinkClassName = resolveSidebarSlotClass(classNames?.recordLink, itemContext);
		const recordLabelClassName = resolveSidebarSlotClass(classNames?.recordLabel, itemContext);
		const badgeClassName = resolveSidebarSlotClass(classNames?.badge, itemContext);
		const labelIsVisible = expanded || inFlyout;
		const label =
			labelBehavior === "static" ? (
				labelIsVisible ? (
					<span className={cn("min-w-0 flex-1 truncate", recordLabelClassName)}>
						{item.label}
					</span>
				) : null
			) : (
				<span
					className={cn(
						"truncate transition-all duration-[220ms]",
						labelIsVisible ? "max-w-[12rem] opacity-100" : "max-w-0 opacity-0",
						recordLabelClassName
					)}
				>
					{item.label}
				</span>
			);
		const badge =
			renderBadges && item.badge && labelIsVisible ? (
				<span className={cn("rounded-none px-2 py-0.5 text-[10px]", badgeClassName)}>
					{item.badge}
				</span>
			) : null;
		const content = (
			<>
				<ItemIcon className="h-4 w-4 shrink-0" aria-hidden={true} />
				{label}
				{badge}
			</>
		);
		const itemClassName = cn(
			"group/link flex min-h-[2.75rem] items-center gap-3 overflow-hidden rounded-none px-3 text-[0.88rem] font-bold text-slate-500 transition-all duration-[220ms] ease-out hover:translate-x-1 hover:bg-slate-900/5 hover:text-slate-900",
			nested && "min-h-[1.8rem] px-2 text-[0.76rem]",
			selfActive && "bg-slate-900/10 text-slate-900",
			itemActive && !selfActive && "text-slate-800",
			recordLinkClassName
		);
		// Top-level items are the landing places of the status screen's exit (`data-a00-nav-target`).
		const navTarget = nested || inFlyout ? undefined : NAV_TARGET;
		const children = item.children?.length ? (
			labelBehavior === "static" ? (
				<div
					className={cn(
						"mt-1 flex flex-col gap-1 border-l border-slate-200/50 pl-2",
						classNames?.recordChildren,
						!labelIsVisible && "hidden"
					)}
				>
					{item.children.map(child => renderRecordLink(child, true, inFlyout))}
				</div>
			) : (
				<div
					className={cn(
						"mt-1 flex flex-col gap-1 border-l border-slate-200/50 pl-2 transition-all",
						classNames?.recordChildren,
						expanded || inFlyout ? "opacity-100" : "hidden opacity-0"
					)}
				>
					{item.children.map(child => renderRecordLink(child, true, inFlyout))}
				</div>
			)
		) : null;

		return (
			<div key={item.label} className={cn(nested && "pl-6", recordItemClassName)}>
				{item.disabled ? (
					<span
						className={itemClassName}
						aria-disabled="true"
						aria-label={item.label}
						title={item.label}
						{...navTarget}
					>
						{content}
					</span>
				) : (
					<LinkComponent
						href={item.href || "#"}
						className={itemClassName}
						aria-current={selfActive ? "page" : undefined}
						aria-label={item.label}
						title={item.label}
						{...navTarget}
					>
						{content}
					</LinkComponent>
				)}
				{children}
			</div>
		);
	};

	const renderUtilityLink = (item: SidebarNavItem) => {
		const active = isSidebarNavItemActive(pathname, item.href, item.exact, exactMatchPaths);
		const treeActive = isSidebarNavItemTreeActive(pathname, item, exactMatchPaths);
		const Icon = item.icon;
		const itemContext: SidebarItemContext = {
			nested: false,
			inFlyout: false,
			active,
			treeActive,
			disabled: Boolean(item.disabled),
			expanded,
			utility: true,
		};
		const utilityClassName = resolveSidebarSlotClass(classNames?.utility, itemContext);
		const recordItemClassName = resolveSidebarSlotClass(classNames?.recordItem, itemContext);
		const recordLabelClassName = resolveSidebarSlotClass(classNames?.recordLabel, itemContext);
		const badgeClassName = resolveSidebarSlotClass(classNames?.badge, itemContext);
		const label =
			labelBehavior === "static" ? (
				expanded ? (
					<span className={cn("min-w-0 flex-1 truncate", recordLabelClassName)}>
						{item.label}
					</span>
				) : null
			) : (
				<span
					className={cn(
						"truncate transition-all duration-[220ms]",
						expanded ? "max-w-[12rem] opacity-100" : "max-w-0 opacity-0",
						recordLabelClassName
					)}
				>
					{item.label}
				</span>
			);
		const badge =
			renderBadges && item.badge && expanded ? (
				<span className={cn("rounded-none px-2 py-0.5 text-[10px]", badgeClassName)}>
					{item.badge}
				</span>
			) : null;
		const content = (
			<>
				<Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
				{label}
				{badge}
			</>
		);
		const utilityLinkClassName = cn(
			"flex min-h-[2.75rem] items-center gap-3 overflow-hidden rounded-none px-3 text-[0.88rem] font-bold text-slate-500 transition-all hover:translate-x-1 hover:bg-slate-900/5 hover:text-slate-900",
			active && "bg-slate-900/10 text-slate-900",
			utilityClassName
		);
		const link = item.disabled ? (
			<span
				key={item.label}
				className={utilityLinkClassName}
				aria-disabled="true"
				aria-label={item.label}
				title={item.label}
				{...NAV_TARGET}
			>
				{content}
			</span>
		) : (
			<LinkComponent
				key={item.label}
				href={item.href || "#"}
				className={utilityLinkClassName}
				aria-current={active ? "page" : undefined}
				aria-label={item.label}
				title={item.label}
				{...NAV_TARGET}
			>
				{content}
			</LinkComponent>
		);

		return classNames?.recordItem !== undefined ? (
			<div key={item.label} className={cn(recordItemClassName)}>
				{link}
			</div>
		) : (
			link
		);
	};

	const brandDetails = (
		<span className="flex min-w-0 flex-col truncate">
			<strong
				className={cn(
					"font-display text-lg font-black leading-none text-slate-900",
					classNames?.brandTitle
				)}
			>
				{brand.title}
			</strong>
			{brand.subtitle ? (
				<small
					className={cn(
						"mt-1 truncate font-mono text-[0.68rem] font-bold uppercase text-slate-500",
						classNames?.brandSubtitle
					)}
				>
					{brand.subtitle}
				</small>
			) : null}
		</span>
	);
	const brandLinkClassName = cn(
		"flex min-w-0 items-center gap-3 transition-all duration-[220ms]",
		expanded ? "flex-1 opacity-100" : "pointer-events-none w-0 opacity-0",
		classNames?.brandLink
	);
	const brandClassName = cn(
		"relative z-10 flex items-center p-4",
		expanded ? "gap-2" : "gap-0",
		classNames?.brand
	);
	return (
		<aside
			className={cn(
				"sidebar-dock group/dock sticky top-4 z-40 hidden h-[calc(100vh-2rem)] flex-col rounded-none border border-slate-200/50 bg-white/60 shadow-[4px_4px_0_#181918] backdrop-blur-xl transition-all duration-[320ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] lg:my-4 lg:ml-4 lg:flex",
				expanded ? "w-[16.5rem]" : "w-[4.75rem]",
				"my-4 ml-4",
				className,
				classNames?.root
			)}
			aria-label={labels.navigation}
			data-slot={DOCK_SLOT}
			data-collapsible={collapsible ? "true" : "false"}
			data-expanded={expanded ? "true" : "false"}
			data-pinned={pinned ? "true" : "false"}
			onMouseEnter={onMouseEnter}
			onMouseLeave={onMouseLeave}
			onFocusCapture={onFocusCapture}
			onBlurCapture={onBlurCapture}
		>
			{watermark !== "none" && (watermark === "always" || expanded) ? (
				<div
					className={cn(
						"pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-none opacity-[0.03]",
						classNames?.watermark
					)}
				>
					<span
						className={cn(
							"font-display text-[25rem] font-black leading-none tracking-tighter text-slate-900 transition-transform duration-[800ms] ease-out group-hover/dock:scale-110",
							classNames?.watermarkGlyph
						)}
					>
						{brand.sigil || labels.brandSigil}
					</span>
				</div>
			) : null}

			<div className={brandClassName}>
				<LinkComponent
					href={brand.href || homeItem.href || "#"}
					aria-label={brand.ariaLabel || brand.title}
					title={brand.title}
					className={brandLinkClassName}
				>
					<span
						className={cn(
							"flex h-11 w-11 shrink-0 items-center justify-center rounded-none bg-slate-900 font-mono text-[0.82rem] font-black text-white",
							classNames?.sigil
						)}
					>
						{brand.sigil}
					</span>
					{brandDetails}
				</LinkComponent>
				{collapsible ? (
					<button
						type="button"
						className={cn(
							"sidebar-dock__toggle flex h-[2.75rem] w-[2.75rem] shrink-0 items-center justify-center rounded-none border border-slate-200 bg-white/50 text-slate-600 transition-all hover:border-slate-300 hover:bg-white hover:text-slate-900 active:translate-y-[1px]",
							!expanded && "mx-auto w-[2.75rem]",
							classNames?.toggle
						)}
						aria-label={toggleLabel}
						aria-expanded={expanded}
						aria-pressed={pinned}
						title={toggleLabel}
						onMouseDown={event => event.preventDefault()}
						onClick={onTogglePinned}
					>
						<ToggleIcon className="h-4 w-4" aria-hidden={true} />
					</button>
				) : null}
			</div>

			{utilitiesPlacement === "header" && utilities ? (
				<div
					className={cn(
						"relative z-10 mb-2",
						expanded ? "mx-4" : "mx-auto w-11",
						classNames?.utilities
					)}
				>
					{utilities}
				</div>
			) : null}

			{homeItemInNav || navigation.length > 0 ? (
				<div
					className={cn(
						"relative z-10 flex flex-1 flex-col gap-2 px-4 py-2",
						classNames?.section
					)}
				>
					{homeItemInNav ? (
						<>
							{renderRecordLink(homeItem)}
							{renderDivider("a")}
						</>
					) : null}
					{navigation
						.filter(section => section.items.length > 0)
						.map(section => (
							<SidebarSection
								key={section.label}
								section={section}
								pathname={pathname}
								expanded={expanded}
								labelBehavior={labelBehavior}
								exactMatchPaths={exactMatchPaths}
								linkComponent={LinkComponent}
								renderRecordLink={renderRecordLink}
								classNames={classNames}
							/>
						))}
					{navigation.some(section => section.items.length > 0) &&
					navigation.some(section => section.items.length === 0)
						? renderDivider("a")
						: null}
					{navigation
						.filter(section => section.items.length === 0)
						.map(section => (
							<SidebarSection
								key={section.label}
								section={section}
								pathname={pathname}
								expanded={expanded}
								labelBehavior={labelBehavior}
								exactMatchPaths={exactMatchPaths}
								linkComponent={LinkComponent}
								renderRecordLink={renderRecordLink}
								classNames={classNames}
							/>
						))}
				</div>
			) : null}

			<div className="px-4">{renderDivider("b")}</div>

			<div className={cn("relative z-10 flex flex-col gap-1 px-4 pb-4 pt-0", classNames?.footer)}>
				{utilitiesPlacement === "footer" && utilities ? (
					<div className={cn(!expanded && "mx-auto w-11", classNames?.utilities)}>
						{utilities}
					</div>
				) : null}
				{actions.map(renderUtilityLink)}
			</div>
		</aside>
	);
}

function resolveSidebarSlotClass(
	slot: SidebarDockClassNames[keyof SidebarDockClassNames],
	context: SidebarItemContext
) {
	return typeof slot === "function" ? slot(context) : slot;
}

type SidebarSectionProps = {
	section: SidebarNavSection;
	pathname: string | null;
	expanded: boolean;
	labelBehavior: "animated" | "static";
	exactMatchPaths: readonly string[];
	linkComponent: SidebarLinkComponent;
	renderRecordLink: (item: SidebarNavItem, nested?: boolean, inFlyout?: boolean) => ReactNode;
	classNames?: SidebarDockClassNames;
};

function SidebarSection({
	section,
	pathname,
	expanded,
	labelBehavior,
	exactMatchPaths,
	linkComponent: LinkComponent,
	renderRecordLink,
	classNames,
}: SidebarSectionProps) {
	const active = isSidebarSectionActive(pathname, section, exactMatchPaths);
	const selfActive = isSidebarNavItemActive(pathname, section.href, section.exact, exactMatchPaths);
	const SectionIcon = section.icon;
	const hasItems = section.items.length > 0;
	const sectionContext: SidebarItemContext = {
		nested: false,
		inFlyout: false,
		active: selfActive,
		treeActive: active,
		disabled: Boolean(section.disabled),
		expanded,
		utility: false,
	};
	const recordTitleClassName = resolveSidebarSlotClass(classNames?.recordTitle, sectionContext);
	const recordTitleHoverClassName = resolveSidebarSlotClass(
		classNames?.recordTitleHover,
		sectionContext
	);
	const titleClasses = cn(
		"flex min-h-[2.25rem] items-center gap-3 overflow-hidden rounded-none px-3 font-bold text-slate-500 transition-all",
		active && "bg-slate-900/5 text-slate-900",
		recordTitleClassName
	);
	const linkTitleClasses =
		recordTitleHoverClassName === undefined
			? cn(titleClasses, "hover:translate-x-1 hover:bg-slate-900/5 hover:text-slate-900")
			: cn(
					"hover:translate-x-1 hover:bg-slate-900/5 hover:text-slate-900",
					titleClasses,
					recordTitleHoverClassName
				);
	const content = (
		<>
			<SectionIcon className="h-4 w-4 shrink-0" aria-hidden={true} />
			{labelBehavior === "static" ? (
				expanded ? (
					<span className={cn("min-w-0 flex-1 truncate", classNames?.sectionLabel)}>
						{section.label}
					</span>
				) : null
			) : (
				<span
					className={cn(
						"flex-1 truncate transition-all duration-[220ms]",
						expanded ? "max-w-[12rem] opacity-100" : "max-w-0 opacity-0",
						classNames?.sectionLabel
					)}
				>
					{section.label}
				</span>
			)}
			{labelBehavior === "static" ? (
				hasItems && expanded ? (
					<ChevronRight
						className={cn("h-3.5 w-3.5 shrink-0", classNames?.sectionChevron)}
						aria-hidden={true}
					/>
				) : null
			) : hasItems ? (
				<ChevronRight
					className={cn(
						"h-3.5 w-3.5 shrink-0 opacity-50 transition-all duration-[220ms]",
						expanded ? "opacity-100" : "opacity-0",
						classNames?.sectionChevron
					)}
					aria-hidden={true}
				/>
			) : null}
		</>
	);

	return (
		<div className={cn("group/section relative flex flex-col gap-1", classNames?.record)}>
			{section.href ? (
				section.disabled ? (
					<span
						className={linkTitleClasses}
						aria-disabled="true"
						aria-label={section.label}
						title={section.label}
						{...NAV_TARGET}
					>
						{content}
					</span>
				) : (
					<LinkComponent
						href={section.href}
						className={linkTitleClasses}
						aria-current={active ? "page" : undefined}
						aria-label={section.label}
						title={section.label}
						{...NAV_TARGET}
					>
						{content}
					</LinkComponent>
				)
			) : (
				<div
					className={cn(titleClasses, "cursor-default")}
					aria-label={section.label}
					title={section.label}
					{...NAV_TARGET}
				>
					{content}
				</div>
			)}

			{hasItems ? (
				<div
					className={cn(
						"absolute left-full top-0 z-50 hidden pl-2 group-hover/section:flex",
						classNames?.flyoutPositioner
					)}
				>
					<div
						className={cn(
							"flex w-64 flex-col overflow-hidden rounded-none border border-slate-200/50 bg-white/95 p-3 shadow-[4px_4px_0_#181918] backdrop-blur-xl",
							classNames?.flyout
						)}
					>
						<div className="mb-3 px-2 pt-1">
							<span
								className={cn(
									"font-display text-sm font-black text-slate-900",
									classNames?.flyoutTitle
								)}
							>
								{section.label}
							</span>
							{section.description ? (
								<p
									className={cn(
										"mt-0.5 text-[0.68rem] font-bold uppercase tracking-wide text-slate-500",
										classNames?.flyoutDescription
									)}
								>
									{section.description}
								</p>
							) : null}
						</div>
						<div className={cn("flex flex-col gap-1", classNames?.recordItems)}>
							{section.items.map(item => renderRecordLink(item, false, true))}
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}
