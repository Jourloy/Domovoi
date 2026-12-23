/*
 * No "use client": a thin wrapper over the Base UI Toggle (a client component itself), no hooks, so the toggle stays
 * importable from Server Components.
 */
import {Toggle as TogglePrimitive} from "@base-ui/react/toggle";
import {mergeClassName} from "../_internal";
import {toggleVariants, type ToggleVariantProps} from "./variants";

export type ToggleProps<Value extends string = string> = TogglePrimitive.Props<Value> & ToggleVariantProps;

/**
 * A button that stays pressed: `aria-pressed` and `data-pressed` follow the state. Uncontrolled with `defaultPressed`,
 * controlled with `pressed` and `onPressedChange`. A toggle with only an icon needs an `aria-label`.
 */
function Toggle<Value extends string = string>({
	className,
	variant = "default",
	size = "default",
	...props
}: ToggleProps<Value>) {
	return (
		<TogglePrimitive
			data-slot="toggle"
			className={mergeClassName(toggleVariants({variant, size}), className)}
			{...props}
		/>
	);
}

export {Toggle};
