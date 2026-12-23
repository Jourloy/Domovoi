/*
 * No "use client": the parts of Base UI Avatar are client modules themselves, and the wrappers add only classes, so a Server
 * Component can render an avatar, a group and a badge.
 */
import type {ComponentProps} from "react";
import {Avatar as AvatarPrimitive} from "@base-ui/react/avatar";
import {mergeClassName} from "../_internal";
import {cn} from "../../utils";
import styles from "./avatar.module.css";

/** 32, 40 and 48 px (00.md section 8.2). shadcn has 24, 32 and 40. */
export type AvatarSize = "default" | "sm" | "lg";

export type AvatarProps = AvatarPrimitive.Root.Props & {
	size?: AvatarSize;
};
export type AvatarImageProps = AvatarPrimitive.Image.Props;
export type AvatarFallbackProps = AvatarPrimitive.Fallback.Props;
export type AvatarBadgeProps = ComponentProps<"span">;
export type AvatarGroupProps = ComponentProps<"div">;
export type AvatarGroupCountProps = ComponentProps<"div">;

/** A user's picture or initials in a square. Put `AvatarImage` and `AvatarFallback` inside. */
function Avatar({className, size = "default", ...props}: AvatarProps) {
	return (
		<AvatarPrimitive.Root
			data-slot="avatar"
			data-size={size}
			className={mergeClassName(styles.root, className)}
			{...props}
		/>
	);
}

/** The picture. Base UI renders it only after it has loaded, until then (and after an error) the fallback is shown. */
function AvatarImage({className, ...props}: AvatarImageProps) {
	return (
		<AvatarPrimitive.Image
			data-slot="avatar-image"
			className={mergeClassName(styles.image, className)}
			{...props}
		/>
	);
}

/** Initials (or an icon) while there is no picture. `delay` (ms) waits before showing it, to avoid a flash on a fast load. */
function AvatarFallback({className, ...props}: AvatarFallbackProps) {
	return (
		<AvatarPrimitive.Fallback
			data-slot="avatar-fallback"
			className={mergeClassName(styles.fallback, className)}
			{...props}
		/>
	);
}

/** A status mark on the lower corner: a dot, or a small icon inside. Name the status with text (`sr-only`) when it matters. */
function AvatarBadge({className, ...props}: AvatarBadgeProps) {
	return <span data-slot="avatar-badge" className={cn(styles.badge, className)} {...props} />;
}

/** Overlapping avatars of one size. */
function AvatarGroup({className, ...props}: AvatarGroupProps) {
	return <div data-slot="avatar-group" className={cn(styles.group, className)} {...props} />;
}

/** The "+3" at the end of a group. It takes the size of the avatars next to it. */
function AvatarGroupCount({className, ...props}: AvatarGroupCountProps) {
	return <div data-slot="avatar-group-count" className={cn(styles.count, className)} {...props} />;
}

export {Avatar, AvatarImage, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarBadge};
