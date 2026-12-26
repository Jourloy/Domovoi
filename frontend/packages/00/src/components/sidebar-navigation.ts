import type {AnchorHTMLAttributes, ComponentType, ReactNode} from "react";
import {uiText} from "../locale";

export type SidebarIcon = ComponentType<{
	className?: string;
	"aria-hidden"?: boolean;
}>;

export type SidebarNavItem = {
	label: string;
	href?: string;
	icon: SidebarIcon;
	index?: string;
	badge?: string;
	/**
	 * A short form of `label` for the bottom bar of `SidebarMobileNav`, where five full labels may not fit; it is the
	 * visible text. An abbreviation (without its trailing dot it starts `label`: "Откл." for "Отключения") keeps `label`
	 * as the accessible name (`aria-label` on the link, hidden text on a disabled item). Another word stays the name
	 * itself, so the name contains the text on screen (WCAG 2.5.3, label in name). Ignored when empty or equal to
	 * `label`. The dock does not use it.
	 */
	compactLabel?: string;
	description?: string;
	exact?: boolean;
	disabled?: boolean;
	children?: SidebarNavItem[];
};

export type SidebarNavSection = SidebarNavItem & {
	items: SidebarNavItem[];
};

export type SidebarNavGroup = SidebarNavSection;

export type SidebarBrand = {
	title: string;
	// Опционален: слот сигила может быть скрыт темой (SidebarInkTheme прячет
	// его display:none), и приложению без видимого чипа нечего передавать.
	sigil?: ReactNode;
	href?: string;
	subtitle?: string;
	ariaLabel?: string;
};

export type SidebarLabels = {
	collapse: string;
	pin: string;
	navigation: string;
	brandTitle: string;
	brandSigil: string;
	brandAriaLabel: string;
};

export type SidebarLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
	href: string;
};

export type SidebarLinkComponent = ComponentType<SidebarLinkProps>;

export type SidebarItemContext = {
	nested: boolean;
	inFlyout: boolean;
	active: boolean;
	treeActive: boolean;
	disabled: boolean;
	expanded: boolean;
	utility: boolean;
};

export type SidebarSlotClass = string | ((ctx: SidebarItemContext) => string | undefined);

export type SidebarDockClassNames = {
	root?: string;
	brand?: string;
	brandLink?: string;
	brandTitle?: string;
	brandSubtitle?: string;
	sigil?: string;
	toggle?: string;
	section?: string;
	record?: string;
	recordTitle?: SidebarSlotClass;
	recordTitleHover?: SidebarSlotClass;
	recordItems?: string;
	recordLink?: SidebarSlotClass;
	recordLabel?: SidebarSlotClass;
	recordChildren?: string;
	recordItem?: SidebarSlotClass;
	sectionLabel?: string;
	sectionChevron?: string;
	flyout?: string;
	flyoutPositioner?: string;
	flyoutTitle?: string;
	flyoutDescription?: string;
	divider?: string;
	footer?: string;
	utility?: SidebarSlotClass;
	badge?: SidebarSlotClass;
	watermark?: string;
	watermarkGlyph?: string;
	utilities?: string;
};

export type SidebarBehavior = "collapsible" | "static";

export type SidebarMobileNavClassNames = {
	root?: string;
	item?: string;
	activeItem?: string;
	icon?: string;
	label?: string;
	utilities?: string;
};

export type SidebarShellClassNames = {
	root?: string;
	dock?: SidebarDockClassNames;
	mobileNav?: SidebarMobileNavClassNames;
	main?: string;
	content?: string;
};

function normalizeSidebarHref(value: string) {
	const path = value.split("?")[0] ?? "";
	return path.length > 1 ? path.replace(/\/$/, "") : path;
}

export function isSidebarNavItemActive(
	pathname: string | null,
	href?: string,
	exact = false,
	exactPaths: readonly string[] = ["/app", "/admin"]
) {
	if (!pathname || !href) return false;
	const currentPath = normalizeSidebarHref(pathname);
	const itemPath = normalizeSidebarHref(href);
	if (exact || exactPaths.includes(itemPath)) return currentPath === itemPath;
	return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}

export function isSidebarNavItemTreeActive(
	pathname: string | null,
	item: SidebarNavItem,
	exactPaths: readonly string[] = ["/app", "/admin"]
): boolean {
	return (
		isSidebarNavItemActive(pathname, item.href, item.exact, exactPaths) ||
		(item.children?.some(child => isSidebarNavItemTreeActive(pathname, child, exactPaths)) ?? false)
	);
}

export function isSidebarSectionActive(
	pathname: string | null,
	section: SidebarNavSection,
	exactPaths: readonly string[] = ["/app", "/admin"]
) {
	return (
		isSidebarNavItemActive(pathname, section.href, section.exact, exactPaths) ||
		section.items.some(item => isSidebarNavItemTreeActive(pathname, item, exactPaths))
	);
}

export function isSidebarNavSection(
	item: SidebarNavItem | SidebarNavSection
): item is SidebarNavSection {
	return Array.isArray((item as SidebarNavSection).items);
}

export const defaultSidebarLabels: SidebarLabels = {
	get collapse() {
		return uiText("Свернуть меню");
	},
	get pin() {
		return uiText("Закрепить меню");
	},
	get navigation() {
		return uiText("Основная навигация");
	},
	get brandTitle() {
		return uiText("Боковая панель");
	},
	get brandSigil() {
		return uiText("БП");
	},
	get brandAriaLabel() {
		return uiText("Навигация боковой панели");
	},
};
