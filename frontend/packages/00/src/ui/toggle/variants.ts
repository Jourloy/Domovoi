/*
 * Class names of a toggle, for code that needs them without the component (the toggle group items use them). No
 * "use client", no React: callable from Server Components, like shadcn's `toggleVariants`.
 */
import {cn} from "../../utils";
import styles from "./toggle.module.css";

export type ToggleVariant = "default" | "outline";
export type ToggleSize = "default" | "sm" | "lg";

/** Same shape as shadcn's `VariantProps<typeof toggleVariants>`: both props accept `null` to mean the default. */
export type ToggleVariantProps = {
	variant?: ToggleVariant | null;
	size?: ToggleSize | null;
};

const variantClass: Record<ToggleVariant, string | undefined> = {
	default: styles.default,
	outline: styles.outline,
};
const sizeClass: Record<ToggleSize, string | undefined> = {
	default: styles.sizeDefault,
	sm: styles.sizeSm,
	lg: styles.sizeLg,
};

export function toggleVariants({
	variant,
	size,
	className,
}: ToggleVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], sizeClass[size ?? "default"], className);
}
