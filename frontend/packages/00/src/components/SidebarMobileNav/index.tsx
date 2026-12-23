import type {CSSProperties, ReactNode} from "react";
import Link from "next/link";
import {cn} from "../../utils";
import {
	defaultSidebarLabels,
	type SidebarLabels,
	type SidebarLinkComponent,
	type SidebarMobileNavClassNames,
	type SidebarNavItem,
	type SidebarNavSection,
	isSidebarNavItemActive,
	isSidebarNavSection,
	isSidebarSectionActive,
} from "../sidebar-navigation";

/**
 * Visually hidden, still read aloud: the `sr-only` technique inline, so the full name of a disabled item with a short
 * form does not show up as a second line when the host has no Tailwind utilities.
 */
const visuallyHidden: CSSProperties = {
	position: "absolute",
	width: 1,
	height: 1,
	margin: -1,
	padding: 0,
	overflow: "hidden",
	clip: "rect(0, 0, 0, 0)",
	whiteSpace: "nowrap",
	border: 0,
};

/** "Откл." abbreviates "Отключения": without its trailing dot the short form starts the label. */
function abbreviates(short: string, label: string) {
	const stem = short.replace(/\.$/, "").trim().toLowerCase();
	return stem.length > 0 && label.toLowerCase().startsWith(stem);
}

export type SidebarMobileNavProps = {
	homeItem: SidebarNavItem;
	navigation: SidebarNavSection[];
	actions: SidebarNavItem[];
	utilities?: ReactNode;
	pathname: string | null;
	labels?: Partial<SidebarLabels>;
	linkComponent?: SidebarLinkComponent;
	itemClassName?: string;
	className?: string;
	classNames?: SidebarMobileNavClassNames;
	exactMatchPaths?: string[];
};

export function SidebarMobileNav({
	homeItem,
	navigation,
	actions,
	utilities,
	pathname,
	labels: labelsOverride,
	linkComponent: LinkComponent = Link,
	itemClassName,
	className,
	classNames,
	exactMatchPaths = ["/app", "/admin"],
}: SidebarMobileNavProps) {
	const labels = {...defaultSidebarLabels, ...labelsOverride};
	const navigationItems: Array<SidebarNavItem | SidebarNavSection> = [homeItem, ...navigation];
	const streamerItems: Array<SidebarNavItem | SidebarNavSection> = [
		...navigationItems,
		...actions.filter(action => !navigationItems.some(item => item.href === action.href)),
	].slice(0, 5);
	const fallbackItems: Array<SidebarNavItem | SidebarNavSection> = [homeItem, ...actions].slice(0, 5);
	const items: Array<SidebarNavItem | SidebarNavSection> =
		navigation.length > 0 ? streamerItems : fallbackItems;

	return (
		<>
			{utilities ? (
				<div
					className={cn(
						"fixed bottom-[5.5rem] left-0 right-0 z-40 px-4 lg:hidden",
						classNames?.utilities
					)}
				>
					{utilities}
				</div>
			) : null}
			<nav
				className={cn("sidebar-mobile-nav", className, classNames?.root)}
				aria-label={labels.navigation}
			>
				{items.map(item => {
					const Icon = item.icon;
					const active = isSidebarNavSection(item)
						? isSidebarSectionActive(pathname, item, exactMatchPaths)
						: isSidebarNavItemActive(pathname, item.href, item.exact, exactMatchPaths);
					const itemClassNameValue = cn(
						"sidebar-mobile-nav__item",
						itemClassName,
						active && "is-active",
						classNames?.item,
						active && classNames?.activeItem
					);

					// The bar shows the short form as text. When it abbreviates the label, a link keeps the full label as its
					// accessible name (aria-label), and a disabled item (a span without a role, where aria-label is not exposed)
					// reads the full label from hidden text and hides the short form. A short form that is another word stays
					// the name itself, so the name always contains the text on screen (WCAG 2.5.3).
					const shortLabel =
						item.compactLabel && item.compactLabel !== item.label
							? item.compactLabel
							: undefined;
					const fullName =
						shortLabel && abbreviates(shortLabel, item.label) ? item.label : undefined;
					const labelClassName = classNames?.label ? cn(classNames.label) : undefined;

					const icon = <Icon className={cn("h-5 w-5", classNames?.icon)} aria-hidden={true} />;

					return item.disabled ? (
						<span
							key={item.label}
							className={itemClassNameValue}
							aria-disabled="true"
							title={item.label}
							data-a00-nav-target=""
						>
							{icon}
							<span className={labelClassName} aria-hidden={fullName ? true : undefined}>
								{shortLabel ?? item.label}
							</span>
							{fullName ? <span style={visuallyHidden}>{fullName}</span> : null}
						</span>
					) : (
						<LinkComponent
							key={item.label}
							href={item.href || "#"}
							className={itemClassNameValue}
							aria-label={fullName}
							aria-current={active ? "page" : undefined}
							data-a00-nav-target=""
						>
							{icon}
							<span className={labelClassName}>{shortLabel ?? item.label}</span>
						</LinkComponent>
					);
				})}
			</nav>
		</>
	);
}
