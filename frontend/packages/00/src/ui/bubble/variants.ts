// No "use client" and no React: `bubbleVariants` is plain string building.
import {cn} from "../../utils";
import styles from "./bubble.module.css";

export type BubbleVariant = "default" | "secondary" | "muted" | "tinted" | "outline" | "ghost" | "destructive";

/** Same shape as shadcn's `VariantProps<typeof bubbleVariants>`: `variant` accepts `null` to mean the default. */
export type BubbleVariantProps = {
	variant?: BubbleVariant | null;
};

const variantClass: Record<BubbleVariant, string | undefined> = {
	default: styles.default,
	secondary: styles.secondary,
	muted: styles.muted,
	tinted: styles.tinted,
	outline: styles.outline,
	ghost: styles.ghost,
	destructive: styles.destructive,
};

/** Class names of the bubble root. The look of the surface itself is applied to its `BubbleContent` child. */
export function bubbleVariants({variant, className}: BubbleVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], className);
}
