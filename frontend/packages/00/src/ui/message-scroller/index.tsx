/*
 * No "use client" here on purpose: this entry only re-exports. The wrappers live in `./message-scroller`, which is a client
 * module (it reaches the parts of @shadcn/react through one object, and a Server Component cannot dot into a client module).
 */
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
} from "./message-scroller";
export type {
	MessageScrollerProviderProps,
	MessageScrollerProps,
	MessageScrollerViewportProps,
	MessageScrollerContentProps,
	MessageScrollerItemProps,
	MessageScrollerButtonProps,
} from "./message-scroller";
