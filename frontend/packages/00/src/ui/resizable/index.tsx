/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./resizable`, which carries the
 * directive because the group shares its `disabled` state with its handles through context.
 */
export {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
	useDefaultLayout,
	useGroupCallbackRef,
	useGroupRef,
	usePanelCallbackRef,
	usePanelRef,
} from "./resizable";
export type {
	ResizableGroupHandle,
	ResizableHandleProps,
	ResizableLayout,
	ResizablePanelGroupProps,
	ResizablePanelHandle,
	ResizablePanelProps,
	ResizablePanelSize,
} from "./resizable";
