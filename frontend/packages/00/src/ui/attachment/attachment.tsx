/*
 * No "use client": `AttachmentTrigger` uses `useRender`, which only runs hooks in the browser (it checks `document`), and
 * `AttachmentAction` is the ui `Button` (a Base UI client component). The other parts are plain markup, so a Server
 * Component can render a whole attachment.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import {Button, type ButtonProps} from "../button";
import styles from "./attachment.module.css";

export type AttachmentState = "idle" | "uploading" | "processing" | "error" | "done";
export type AttachmentSize = "default" | "sm" | "xs";
export type AttachmentOrientation = "horizontal" | "vertical";
export type AttachmentMediaVariant = "icon" | "image";

export type AttachmentProps = ComponentProps<"div"> & {
	/** The upload life cycle. It drives the colours and the shimmer of the title. Default `done`. */
	state?: AttachmentState;
	/** `default`, `sm` or `xs`. Default `default`. Accepts `null` to mean the default, like shadcn's `VariantProps`. */
	size?: AttachmentSize | null;
	/** The media beside the text (`horizontal`) or above it (`vertical`). Accepts `null` to mean the default. */
	orientation?: AttachmentOrientation | null;
};
export type AttachmentMediaProps = ComponentProps<"div"> & {
	/** `icon` (a plate with an icon or a spinner) or `image` (an `<img>`). Accepts `null` to mean the default. */
	variant?: AttachmentMediaVariant | null;
};
export type AttachmentContentProps = ComponentProps<"div">;
export type AttachmentTitleProps = ComponentProps<"span">;
export type AttachmentDescriptionProps = ComponentProps<"span">;
export type AttachmentActionsProps = ComponentProps<"div">;
export type AttachmentActionProps = ButtonProps;
export type AttachmentTriggerProps = useRender.ComponentProps<"button">;
export type AttachmentGroupProps = ComponentProps<"div">;

/**
 * A file or an image: media, name, details and actions in a compact outlined tile. The tile is not interactive by itself;
 * an `AttachmentTrigger` makes the whole tile a button or a link while the actions stay separately clickable.
 */
function Attachment({className, state = "done", size, orientation, ...props}: AttachmentProps) {
	return (
		<div
			data-slot="attachment"
			data-state={state}
			data-size={size ?? "default"}
			data-orientation={orientation ?? "horizontal"}
			className={cn(styles.root, className)}
			{...props}
		/>
	);
}

/** The icon, the spinner or the image of the attachment. */
function AttachmentMedia({className, variant, ...props}: AttachmentMediaProps) {
	return (
		<div
			data-slot="attachment-media"
			data-variant={variant ?? "icon"}
			className={cn(styles.media, className)}
			{...props}
		/>
	);
}

/** The column with the title and the description. It takes the free width of the tile. */
function AttachmentContent({className, ...props}: AttachmentContentProps) {
	return <div data-slot="attachment-content" className={cn(styles.content, className)} {...props} />;
}

/** The file name. It shimmers while the attachment is `uploading` or `processing`. */
function AttachmentTitle({className, ...props}: AttachmentTitleProps) {
	return <span data-slot="attachment-title" className={cn(styles.title, className)} {...props} />;
}

/** Details: the type and size of the file, or the status of the upload. */
function AttachmentDescription({className, ...props}: AttachmentDescriptionProps) {
	return <span data-slot="attachment-description" className={cn(styles.description, className)} {...props} />;
}

/** The buttons at the end of the tile (at the top corner of a vertical one). */
function AttachmentActions({className, ...props}: AttachmentActionsProps) {
	return <div data-slot="attachment-actions" className={cn(styles.actions, className)} {...props} />;
}

/** An action button: the ui `Button`, ghost and `icon-xs` by default. An icon-only action needs an `aria-label`. */
function AttachmentAction({variant, size = "icon-xs", className, ...props}: AttachmentActionProps) {
	return (
		<Button
			data-slot="attachment-action"
			variant={variant ?? "ghost"}
			size={size}
			className={className}
			{...props}
		/>
	);
}

/**
 * A full-tile overlay that opens a link or a dialog. A `<button>` by default; `render={<a href="/file.pdf" />}` makes it a
 * link (the link is then a real `<a>`, not a `role="button"`). It has no text of its own, so give it an `aria-label`.
 */
function AttachmentTrigger({className, render, type, ...props}: AttachmentTriggerProps) {
	return useRender({
		defaultTagName: "button",
		props: {
			...props,
			type: render ? type : (type ?? "button"),
			className: cn(styles.trigger, className),
		},
		render,
		state: {slot: "attachment-trigger"},
	});
}

/** A row of attachments that scrolls sideways and snaps to the tiles. */
function AttachmentGroup({className, ...props}: AttachmentGroupProps) {
	return <div data-slot="attachment-group" className={cn(styles.group, className)} {...props} />;
}

export {
	Attachment,
	AttachmentGroup,
	AttachmentMedia,
	AttachmentContent,
	AttachmentTitle,
	AttachmentDescription,
	AttachmentActions,
	AttachmentAction,
	AttachmentTrigger,
};
