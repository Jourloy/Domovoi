"use client";
import {createContext, useContext, type CSSProperties} from "react";
import {Toggle as TogglePrimitive} from "@base-ui/react/toggle";
import {ToggleGroup as ToggleGroupPrimitive} from "@base-ui/react/toggle-group";
import {cn} from "../../utils";
import {mergeClassName} from "../_internal";
import {toggleVariants, type ToggleVariantProps} from "../toggle";
import styles from "./toggle-group.module.css";

export type ToggleGroupOrientation = "horizontal" | "vertical";
export type ToggleGroupProps<Value extends string = string> = ToggleGroupPrimitive.Props<Value> &
	ToggleVariantProps & {
		/** Gap between the items in 4 px steps. `0` joins them into one segmented control. Default `2`. */
		spacing?: number;
		orientation?: ToggleGroupOrientation;
	};
export type ToggleGroupItemProps<Value extends string = string> = TogglePrimitive.Props<Value> & ToggleVariantProps;

type ToggleGroupContextValue = ToggleVariantProps & {
	spacing?: number;
	orientation?: ToggleGroupOrientation;
};

/** Carries `variant`, `size`, `spacing` and `orientation` from the group to its items, as in shadcn. */
const ToggleGroupContext = createContext<ToggleGroupContextValue>({
	size: "default",
	variant: "default",
	spacing: 2,
	orientation: "horizontal",
});

/**
 * Row (or column) of toggles with one shared state. One item can be on at a time; with `multiple` any number.
 * `value` and `defaultValue` are arrays of item values. Arrow keys move the focus between items.
 */
function ToggleGroup<Value extends string = string>({
	className,
	variant,
	size,
	spacing = 2,
	orientation = "horizontal",
	children,
	style,
	...props
}: ToggleGroupProps<Value>) {
	return (
		<ToggleGroupPrimitive
			data-slot="toggle-group"
			data-variant={variant}
			data-size={size}
			data-spacing={spacing}
			data-orientation={orientation}
			orientation={orientation}
			className={mergeClassName(styles.group, className)}
			style={
				typeof style === "function"
					? state => ({...style(state), "--gap": spacing}) as CSSProperties
					: ({...style, "--gap": spacing} as CSSProperties)
			}
			{...props}
		>
			<ToggleGroupContext.Provider value={{variant, size, spacing, orientation}}>
				{children}
			</ToggleGroupContext.Provider>
		</ToggleGroupPrimitive>
	);
}

function ToggleGroupItem<Value extends string = string>({
	className,
	children,
	variant = "default",
	size = "default",
	...props
}: ToggleGroupItemProps<Value>) {
	const context = useContext(ToggleGroupContext);
	const itemVariant = context.variant || variant;
	const itemSize = context.size || size;
	return (
		<TogglePrimitive
			data-slot="toggle-group-item"
			data-variant={itemVariant}
			data-size={itemSize}
			data-spacing={context.spacing}
			className={mergeClassName(
				cn(styles.item, toggleVariants({variant: itemVariant, size: itemSize})),
				className
			)}
			{...props}
		>
			{children}
		</TogglePrimitive>
	);
}

export {ToggleGroup, ToggleGroupItem};
