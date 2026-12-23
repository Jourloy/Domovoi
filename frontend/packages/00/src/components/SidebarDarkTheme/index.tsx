import {cn} from "../../utils";
import type {SidebarDividerProps} from "../SidebarDock";
import type {
	SidebarDockClassNames,
	SidebarItemContext,
	SidebarMobileNavClassNames,
	SidebarShellClassNames,
} from "../sidebar-navigation";
import styles from "./sidebar-dark.module.css";

const itemClassName = ({active, treeActive}: SidebarItemContext) =>
	cn(styles.item, (active || treeActive) && styles.itemActive);

/** Dark navigation (square since the "Окна" edition); page surfaces and product content belong to the host. */
export const darkSidebarDockClassNames: SidebarDockClassNames = {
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
	flyoutDescription: styles.flyoutDescription,
	divider: styles.divider,
	footer: styles.footer,
	utility: itemClassName,
	watermark: styles.watermark,
};

export const darkSidebarMobileNavClassNames: SidebarMobileNavClassNames = {
	root: styles.mobile,
	item: styles.mobileItem,
	activeItem: styles.mobileActive,
	label: styles.mobileLabel,
	utilities: styles.mobileUtilities,
};

export const darkSidebarShellClassNames: SidebarShellClassNames = {
	dock: darkSidebarDockClassNames,
	mobileNav: darkSidebarMobileNavClassNames,
};

/** Optional class for host-provided links/buttons in the utilities slot. */
export const darkSidebarUtilityClassName = styles.utilityButton;

/** Two white brush strokes, kept as inline vectors at expanded and collapsed widths. */
export function SidebarBrushDivider({className, variant = "a"}: SidebarDividerProps) {
	return (
		<div className={cn(styles.divider, className)} aria-hidden="true">
			<svg
				viewBox="0 0 240 12"
				preserveAspectRatio="none"
				className={styles.brush}
				fill="none"
				stroke="currentColor"
				strokeLinecap="round"
				focusable="false"
			>
				{(variant === "a" ? brushA : brushB).map(([path, width, opacity]) => (
					<path
						key={path}
						d={path}
						strokeWidth={width}
						opacity={opacity}
						vectorEffect="non-scaling-stroke"
					/>
				))}
			</svg>
		</div>
	);
}

// Loaded bristles, a dry tail and stray strands give each rule its own silhouette.
const brushA = [
	["M4 6.4 C26 4.7 48 4.3 74 5.2", 3, 1],
	["M70 5.1 C104 6.2 132 4.3 168 5.3", 2, 1],
	["M164 5.2 C186 5.7 200 4.8 214 5.2", 1.2, 0.9],
	["M223 5 L236 4.6", 1, 0.6],
	["M16 8.9 C34 8.3 52 8.7 68 8.2", 1, 0.32],
] as const;

const brushB = [
	["M4 5.2 C24 6.3 44 6.7 68 5.8", 3, 1],
	["M64 5.9 C98 4.7 128 6.6 164 5.5", 2, 1],
	["M160 5.6 C182 5 198 6 212 5.5", 1.2, 0.9],
	["M220 5.7 L234 6.1", 1, 0.6],
	["M148 8.4 C168 9 188 8.5 208 9", 1, 0.32],
] as const;
