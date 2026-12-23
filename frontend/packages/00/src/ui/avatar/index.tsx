/*
 * No "use client" here on purpose: the parts are Base UI client modules or plain markup, so Server Components can render them.
 */
export {Avatar, AvatarImage, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarBadge} from "./avatar";
export type {
	AvatarProps,
	AvatarSize,
	AvatarImageProps,
	AvatarFallbackProps,
	AvatarBadgeProps,
	AvatarGroupProps,
	AvatarGroupCountProps,
} from "./avatar";
