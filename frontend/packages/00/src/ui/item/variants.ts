// No "use client" and no React: `itemVariants` is callable from Server Components (on an `<a>` or a `<Link>`).
import {cn} from "../../utils";
import styles from "./item.module.css";

export type ItemVariant = "default" | "outline" | "muted";
export type ItemSize = "default" | "sm" | "xs";
export type ItemMediaVariant = "default" | "icon" | "image";

/** Same shape as shadcn's `VariantProps<typeof itemVariants>`: both props accept `null` to mean the default. */
export type ItemVariantProps = {
	variant?: ItemVariant | null;
	size?: ItemSize | null;
};
export type ItemMediaVariantProps = {
	variant?: ItemMediaVariant | null;
};

const variantClass: Record<ItemVariant, string | undefined> = {
	default: styles.default,
	outline: styles.outline,
	muted: styles.muted,
};
const sizeClass: Record<ItemSize, string | undefined> = {
	default: styles.sizeDefault,
	sm: styles.sizeSm,
	xs: styles.sizeXs,
};
const mediaClass: Record<ItemMediaVariant, string | undefined> = {
	default: styles.mediaDefault,
	icon: styles.mediaIcon,
	image: styles.mediaImage,
};

/**
 * Class names of an item, for an element that must look like one but is not rendered by `<Item>`. The usual way to
 * get a link item is `<Item render={<a href="/docs" />}>`.
 */
export function itemVariants({
	variant,
	size,
	className,
}: ItemVariantProps & {className?: string} = {}) {
	return cn(styles.root, variantClass[variant ?? "default"], sizeClass[size ?? "default"], className);
}

/** Class names of the media slot of an item. */
export function itemMediaVariants({
	variant,
	className,
}: ItemMediaVariantProps & {className?: string} = {}) {
	return cn(styles.media, mediaClass[variant ?? "default"], className);
}
