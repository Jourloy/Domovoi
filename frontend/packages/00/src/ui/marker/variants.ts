// No "use client" and no React: `markerVariants` is callable from Server Components (on an `<a>` or a `<Link>`).
import {cn} from "../../utils";
import styles from "./marker.module.css";

export type MarkerVariant = "default" | "separator" | "border";

/** Same shape as shadcn's `VariantProps<typeof markerVariants>`: `variant` accepts `null` to mean the default. */
export type MarkerVariantProps = {
	variant?: MarkerVariant | null;
};

const variantClass: Record<MarkerVariant, string | undefined> = {
	default: undefined,
	separator: styles.separator,
	border: styles.border,
};

/**
 * Class names of a marker, for an element that must look like one but is not rendered by `<Marker>`.
 * The usual way to get a link marker is `<Marker render={<a href="/files" />}>`.
 */
export function markerVariants({variant, className}: MarkerVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], className);
}
