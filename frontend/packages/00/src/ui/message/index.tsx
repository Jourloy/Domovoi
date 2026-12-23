/*
 * No "use client" here on purpose: the parts are plain markup, so Server Components can render them.
 */
export {Message, MessageGroup, MessageAvatar, MessageContent, MessageHeader, MessageFooter} from "./message";
export type {
	MessageAlign,
	MessageGroupProps,
	MessageProps,
	MessageAvatarProps,
	MessageContentProps,
	MessageHeaderProps,
	MessageFooterProps,
} from "./message";
