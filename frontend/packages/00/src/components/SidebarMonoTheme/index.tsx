import {cn} from "../../utils";
import type {
	SidebarDockClassNames,
	SidebarItemContext,
	SidebarMobileNavClassNames,
	SidebarShellClassNames,
} from "../sidebar-navigation";
import styles from "./sidebar-mono.module.css";

const itemClassName = ({active, treeActive}: SidebarItemContext) =>
	cn(styles.item, (active || treeActive) && styles.itemActive);

/** Monochrome navigation; page surfaces and product content belong to the host. */
export const monoSidebarDockClassNames: SidebarDockClassNames = {
	root: styles.dock,
	brand: styles.brand,
	sigil: styles.sigil,
	brandTitle: styles.brandTitle,
	brandSubtitle: styles.muted,
	toggle: styles.toggle,
	recordTitle: itemClassName,
	recordTitleHover: styles.itemHover,
	recordLink: itemClassName,
	recordLabel: styles.label,
	recordItems: styles.children,
	recordChildren: styles.children,
	sectionLabel: styles.label,
	sectionChevron: styles.label,
	flyout: styles.flyout,
	flyoutTitle: styles.flyoutTitle,
	flyoutDescription: styles.muted,
	divider: styles.divider,
	footer: styles.footer,
	utility: itemClassName,
	watermark: styles.watermark,
};

export const monoSidebarMobileNavClassNames: SidebarMobileNavClassNames = {
	root: styles.mobile,
	item: styles.mobileItem,
	activeItem: styles.mobileActive,
	label: styles.mobileLabel,
	utilities: styles.mobileUtilities,
};

export const monoSidebarShellClassNames: SidebarShellClassNames = {
	dock: monoSidebarDockClassNames,
	mobileNav: monoSidebarMobileNavClassNames,
};

/** Optional class for host-provided links/buttons in the utilities slot. */
export const monoSidebarUtilityClassName = styles.utilityButton;
