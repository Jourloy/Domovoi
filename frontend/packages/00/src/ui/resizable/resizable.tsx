"use client";
import {createContext, useContext} from "react";
import {GripVerticalIcon} from "lucide-react";
import * as ResizablePrimitive from "react-resizable-panels";
import {cn} from "../../utils";
import styles from "./resizable.module.css";
import {uiText} from "../../locale";

export type ResizablePanelGroupProps = ResizablePrimitive.GroupProps;
export type ResizablePanelProps = ResizablePrimitive.PanelProps;
export type ResizableHandleProps = ResizablePrimitive.SeparatorProps & {
	/** Shows a visible grip in the middle of the handle. */
	withHandle?: boolean;
};

/**
 * Where the library looks for a pointer around a handle: a finger gets 44 px (the touch target of 00.md section 15),
 * a mouse 12 px. The visible line stays 1 px; the library's own default is 20 and 10 px.
 */
const resizeTargetMinimumSize = {coarse: 44, fine: 12} as const;

/**
 * `disabled` on the group stops the resizing but leaves its handles focusable and unmarked, so a keyboard user would land
 * on a control that does nothing. The group tells its handles instead, and each of them becomes `aria-disabled`.
 */
const GroupDisabledContext = createContext(false);

/**
 * Groups the panels and handles and lays them out in a row (`orientation="horizontal"`, the default) or a column
 * (`"vertical"`). Give it a height (`h-[200px]`, a flex parent) or it fills the parent: the library sets 100 % itself.
 */
function ResizablePanelGroup({className, disabled, ...props}: ResizablePanelGroupProps) {
	return (
		<GroupDisabledContext.Provider value={disabled === true}>
			<ResizablePrimitive.Group
				data-slot="resizable-panel-group"
				resizeTargetMinimumSize={resizeTargetMinimumSize}
				disabled={disabled}
				className={cn(styles.group, className)}
				{...props}
			/>
		</GroupDisabledContext.Provider>
	);
}

/**
 * A resizable region. `defaultSize`, `minSize`, `maxSize` take a number (pixels) or a string with a unit
 * (`"25%"`, `"12rem"`). The library applies `className` and `style` to the inner element that scrolls.
 */
function ResizablePanel({className, ...props}: ResizablePanelProps) {
	return <ResizablePrimitive.Panel data-slot="resizable-panel" className={cn(styles.panel, className)} {...props} />;
}

/**
 * The separator between two panels: a 1 px line, `role="separator"`, reachable with Tab and moved with the arrow keys.
 * It must be a direct child of the group, between two panels. A focusable separator needs a name, and the library gives
 * none: «Изменить размер панелей» is the default, `aria-label` or `aria-labelledby` says which panels these are.
 */
function ResizableHandle({withHandle, className, children, disabled, ...props}: ResizableHandleProps) {
	const groupDisabled = useContext(GroupDisabledContext);
	return (
		<ResizablePrimitive.Separator
			data-slot="resizable-handle"
			aria-label={uiText("Изменить размер панелей")}
			className={cn(styles.handle, className)}
			disabled={disabled ?? groupDisabled}
			{...props}
		>
			{withHandle ? (
				<div data-slot="resizable-handle-grip" className={styles.grip}>
					<GripVerticalIcon strokeWidth={1.5} aria-hidden="true" />
				</div>
			) : null}
			{children}
		</ResizablePrimitive.Separator>
	);
}

export {ResizableHandle, ResizablePanel, ResizablePanelGroup};

/*
 * Not in the shadcn file, which leaves them to `react-resizable-panels`: re-exported so that an application does not have
 * to depend on the library only to collapse a panel, read a layout or remember it between visits.
 */
export {
	useDefaultLayout,
	useGroupCallbackRef,
	useGroupRef,
	usePanelCallbackRef,
	usePanelRef,
} from "react-resizable-panels";
export type {
	GroupImperativeHandle as ResizableGroupHandle,
	Layout as ResizableLayout,
	PanelImperativeHandle as ResizablePanelHandle,
	PanelSize as ResizablePanelSize,
} from "react-resizable-panels";
