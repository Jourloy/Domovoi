// No "use client" and no React: `badgeVariants` is callable from Server Components (on an `<a>` or a `<Link>`).
import {cn} from "../../utils";
import styles from "./badge.module.css";

/**
 * `default` ... `link` are the six variants of shadcn. `success`, `warning` and `info` are an extension of 00:
 * the status tones of 00.md section 3.3 (the same pair of tokens as in `Alert`). `destructive` is the fourth tone.
 */
export type BadgeVariant =
	| "default"
	| "secondary"
	| "destructive"
	| "outline"
	| "ghost"
	| "link"
	| "success"
	| "warning"
	| "info";

/** Same shape as shadcn's `VariantProps<typeof badgeVariants>`: `null` means the default. */
export type BadgeVariantProps = {
	variant?: BadgeVariant | null;
};

const variantClass: Record<BadgeVariant, string | undefined> = {
	default: styles.default,
	secondary: styles.secondary,
	destructive: styles.destructive,
	outline: styles.outline,
	ghost: styles.ghost,
	link: styles.link,
	success: styles.success,
	warning: styles.warning,
	info: styles.info,
};

/**
 * Class names of a badge, for an element that must look like one but is not rendered by `<Badge>`.
 * The usual way to get a link badge is `<Badge render={<a href="/news" />}>`.
 */
export function badgeVariants({variant, className}: BadgeVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], className);
}
