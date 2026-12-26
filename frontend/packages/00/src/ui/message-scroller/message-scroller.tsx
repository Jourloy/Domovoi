"use client";
/*
 * Client module. The parts of @shadcn/react are reached through one object (`MessageScroller.Root`, `.Viewport`, ...), and a
 * Server Component cannot dot into a client module: the property would be `undefined` ("Element type is invalid"). Importing
 * the wrappers from a Server Component is fine, because they are client references from here on. Two of the three hooks are
 * re-exported as they are; `useMessageScroller` adds one thing, see there.
 */
import {useMemo, useRef, type ComponentProps} from "react";
import {ArrowDownIcon} from "lucide-react";
import {
	MessageScroller as MessageScrollerPrimitive,
	useMessageScroller as useMessageScrollerPrimitive,
	useMessageScrollerScrollable,
	useMessageScrollerVisibility,
} from "@shadcn/react/message-scroller";
import {cn} from "../../utils";
import {Button, type ButtonProps} from "../button";
import styles from "./message-scroller.module.css";
import {uiText} from "../../locale";

export type MessageScrollerProviderProps = ComponentProps<typeof MessageScrollerPrimitive.Provider>;
export type MessageScrollerProps = ComponentProps<typeof MessageScrollerPrimitive.Root>;
export type MessageScrollerViewportProps = ComponentProps<typeof MessageScrollerPrimitive.Viewport>;
export type MessageScrollerContentProps = ComponentProps<typeof MessageScrollerPrimitive.Content>;
export type MessageScrollerItemProps = ComponentProps<typeof MessageScrollerPrimitive.Item>;
export type MessageScrollerButtonProps = ComponentProps<typeof MessageScrollerPrimitive.Button> &
	Pick<ButtonProps, "variant" | "size">;

/** The headless root: it owns the scroll state and the behaviour props (`autoScroll`, `defaultScrollPosition`, ...). */
function MessageScrollerProvider(props: MessageScrollerProviderProps) {
	return <MessageScrollerPrimitive.Provider {...props} />;
}

/** The frame: lays out the viewport and the scroll button. It fills its parent, so give the parent a height. */
function MessageScroller({className, ...props}: MessageScrollerProps) {
	return (
		<MessageScrollerPrimitive.Root
			data-slot="message-scroller"
			className={cn(styles.root, className)}
			{...props}
		/>
	);
}

/**
 * The scrolling element. It is a keyboard-focusable region named «Сообщения» (override with `aria-label`), so a keyboard
 * user can focus the transcript and scroll it with the arrow keys, Page Up/Down, Home and End.
 */
function MessageScrollerViewport({
	className,
	"aria-label": ariaLabel = uiText("Сообщения"),
	...props
}: MessageScrollerViewportProps) {
	return (
		<MessageScrollerPrimitive.Viewport
			data-slot="message-scroller-viewport"
			aria-label={ariaLabel}
			className={cn(styles.viewport, className)}
			{...props}
		/>
	);
}

/** The transcript: a `role="log"` live region, so new rows are announced politely. Pass `aria-busy` while a reply streams. */
function MessageScrollerContent({className, ...props}: MessageScrollerContentProps) {
	return (
		<MessageScrollerPrimitive.Content
			data-slot="message-scroller-content"
			className={cn(styles.content, className)}
			{...props}
		/>
	);
}

/** A row of the transcript. Give it a stable `messageId`; `scrollAnchor` marks the row a new turn starts with. */
function MessageScrollerItem({className, scrollAnchor = false, ...props}: MessageScrollerItemProps) {
	return (
		<MessageScrollerPrimitive.Item
			data-slot="message-scroller-item"
			scrollAnchor={scrollAnchor}
			className={cn(styles.item, className)}
			{...props}
		/>
	);
}

/**
 * Scrolls to the end (or, with `direction="start"`, to the start) of the transcript. It is inert and invisible until there is
 * something to scroll to. The name is «Прокрутить вниз» («Прокрутить вверх»); pass `children` to replace the icon and the name.
 */
function MessageScrollerButton({
	direction = "end",
	className,
	children,
	render,
	variant = "secondary",
	size = "icon-sm",
	...props
}: MessageScrollerButtonProps) {
	return (
		<MessageScrollerPrimitive.Button
			data-slot="message-scroller-button"
			data-direction={direction}
			data-variant={variant}
			data-size={size}
			direction={direction}
			className={cn(styles.button, className)}
			render={render ?? <Button variant={variant} size={size} />}
			{...props}
		>
			{children ?? (
				<>
					<ArrowDownIcon strokeWidth={1.5} aria-hidden="true" />
					<span className={styles.label}>{direction === "end" ? uiText("Прокрутить вниз") : uiText("Прокрутить вверх")}</span>
				</>
			)}
		</MessageScrollerPrimitive.Button>
	);
}

/**
 * The commands of the scroller. A row that was never on screen has only an estimated height (`content-visibility: auto`), so a jump lands
 * next to its row as soon as the rows around it get their real height. An instant `scrollToMessage` is therefore repeated two frames later,
 * when they have it, unless another command came in between.
 */
function useMessageScroller(): ReturnType<typeof useMessageScrollerPrimitive> {
	const {scrollToMessage, scrollToStart, scrollToEnd} = useMessageScrollerPrimitive();
	const frame = useRef(0);
	return useMemo(
		() => ({
			scrollToMessage: (messageId, options) => {
				cancelAnimationFrame(frame.current);
				const found = scrollToMessage(messageId, options);
				if (found && options?.behavior !== "smooth")
					frame.current = requestAnimationFrame(() => {
						frame.current = requestAnimationFrame(() => scrollToMessage(messageId, options));
					});
				return found;
			},
			scrollToStart: options => {
				cancelAnimationFrame(frame.current);
				return scrollToStart(options);
			},
			scrollToEnd: options => {
				cancelAnimationFrame(frame.current);
				return scrollToEnd(options);
			},
		}),
		[scrollToMessage, scrollToStart, scrollToEnd]
	);
}

export {
	MessageScrollerProvider,
	MessageScroller,
	MessageScrollerViewport,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerButton,
	useMessageScroller,
	useMessageScrollerScrollable,
	useMessageScrollerVisibility,
};
