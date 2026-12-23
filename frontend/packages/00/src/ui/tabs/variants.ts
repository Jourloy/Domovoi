/*
 * Class names of the tab list, for code that needs them without the component. No "use client", no React: callable
 * from Server Components (shadcn exports the same helper as `tabsListVariants`).
 */
import {cn} from "../../utils";
import styles from "./tabs.module.css";

export type TabsListVariant = "default" | "line";

/** Same shape as shadcn's `VariantProps<typeof tabsListVariants>`: `null` means the default. */
export type TabsListVariantProps = {
	variant?: TabsListVariant | null;
};

const variantClass: Record<TabsListVariant, string | undefined> = {
	default: styles.listDefault,
	line: styles.listLine,
};

export function tabsListVariants({variant, className}: TabsListVariantProps & {className?: string} = {}) {
	return cn(styles.list, variantClass[variant ?? "default"], className);
}
