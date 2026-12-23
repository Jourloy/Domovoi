import {cn} from "../../utils";
import styles from "./sidebar.module.css";

export type SidebarMenuButtonVariant = "default" | "outline";
export type SidebarMenuButtonSize = "default" | "sm" | "lg";

/** Same shape as shadcn's `VariantProps<typeof sidebarMenuButtonVariants>`: both props accept `null` for the default. */
export type SidebarMenuButtonVariantProps = {
	variant?: SidebarMenuButtonVariant | null;
	size?: SidebarMenuButtonSize | null;
};

const variantClass: Record<SidebarMenuButtonVariant, string | undefined> = {
	default: styles.variantDefault,
	outline: styles.variantOutline,
};
const sizeClass: Record<SidebarMenuButtonSize, string | undefined> = {
	default: styles.sizeDefault,
	sm: styles.sizeSm,
	lg: styles.sizeLg,
};

/** Class names of a menu row. Not exported from the package; `SidebarMenuButton` uses it. */
export function sidebarMenuButtonVariants({
	variant,
	size,
	className,
}: SidebarMenuButtonVariantProps & {className?: string} = {}) {
	// "peer/menu-button" and "group/menu-button" are Tailwind hooks of the shadcn file, kept so a consumer's utilities such as
	// `peer-data-active/menu-button:opacity-100` still find their anchor.
	return cn("peer/menu-button group/menu-button", styles.menuButton, variantClass[variant ?? "default"], sizeClass[size ?? "default"], className);
}
