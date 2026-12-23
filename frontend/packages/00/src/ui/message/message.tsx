/*
 * No "use client": seven plain `<div>`s with classes. A Server Component renders the whole message.
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./message.module.css";

export type MessageAlign = "start" | "end";

export type MessageGroupProps = ComponentProps<"div">;
export type MessageProps = ComponentProps<"div"> & {
	/** Which edge of the conversation the row sticks to: `end` is the reader's own message. Default `start`. */
	align?: MessageAlign;
};
export type MessageAvatarProps = ComponentProps<"div">;
export type MessageContentProps = ComponentProps<"div">;
export type MessageHeaderProps = ComponentProps<"div">;
export type MessageFooterProps = ComponentProps<"div">;

/** Consecutive messages of one sender. */
function MessageGroup({className, ...props}: MessageGroupProps) {
	return <div data-slot="message-group" className={cn(styles.group, className)} {...props} />;
}

/** One row of a conversation: an avatar and a column (header, bubble, footer). `align="end"` mirrors it. */
function Message({className, align = "start", ...props}: MessageProps) {
	return <div data-slot="message" data-align={align} className={cn(styles.root, className)} {...props} />;
}

/**
 * The avatar slot, aligned to the bottom of the row. A message with a `MessageFooter` lifts it by the footer height,
 * so it stays level with the bubble. Render an empty one on the earlier messages of a group to keep them aligned.
 */
function MessageAvatar({className, ...props}: MessageAvatarProps) {
	return <div data-slot="message-avatar" className={cn(styles.avatar, className)} {...props} />;
}

/** The column with the header, the bubbles and the footer. */
function MessageContent({className, ...props}: MessageContentProps) {
	return <div data-slot="message-content" className={cn(styles.content, className)} {...props} />;
}

/** A line above the bubble: the sender name. */
function MessageHeader({className, ...props}: MessageHeaderProps) {
	return <div data-slot="message-header" className={cn(styles.header, className)} {...props} />;
}

/** A line below the bubble: status or actions. Follows the side of the message. */
function MessageFooter({className, ...props}: MessageFooterProps) {
	return <div data-slot="message-footer" className={cn(styles.footer, className)} {...props} />;
}

export {Message, MessageGroup, MessageAvatar, MessageContent, MessageHeader, MessageFooter};
