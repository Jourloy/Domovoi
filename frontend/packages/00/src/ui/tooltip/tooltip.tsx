"use client";
import {useDirection} from "@base-ui/react/direction-provider";
import {Tooltip as TooltipPrimitive} from "@base-ui/react/tooltip";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./tooltip.module.css";

export type TooltipProviderProps = TooltipPrimitive.Provider.Props;
export type TooltipProps = TooltipPrimitive.Root.Props;
export type TooltipTriggerProps = TooltipPrimitive.Trigger.Props;
export type TooltipContentProps = TooltipPrimitive.Popup.Props &
	Pick<TooltipPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;

/** Shares the open delay between neighbouring tooltips. shadcn's default is no delay (Base UI alone waits 600 ms). */
function TooltipProvider({delay = 0, ...props}: TooltipProviderProps) {
	return <TooltipPrimitive.Provider delay={delay} {...props} />;
}

/** Groups the parts of a tooltip. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const Tooltip = TooltipPrimitive.Root;

function TooltipTrigger(props: TooltipTriggerProps) {
	return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function TooltipContent({
	className,
	side = "top",
	sideOffset = 4,
	align = "center",
	alignOffset = 0,
	children,
	...props
}: TooltipContentProps) {
	const container = usePortalContainer();
	// Base UI turns inline-start / inline-end into left / right by its own direction context (DirectionProvider), not by the
	// `dir` attribute. The arrow follows the same source, so it always sits on the edge that faces the trigger.
	const direction = useDirection();
	return (
		<TooltipPrimitive.Portal container={container}>
			<TooltipPrimitive.Positioner
				align={align}
				alignOffset={alignOffset}
				side={side}
				sideOffset={sideOffset}
				className={styles.positioner}
			>
				<TooltipPrimitive.Popup
					data-slot="tooltip-content"
					data-direction={direction}
					className={mergeClassName(styles.content, className)}
					{...props}
				>
					{children}
					<TooltipPrimitive.Arrow data-slot="tooltip-arrow" className={styles.arrow} />
				</TooltipPrimitive.Popup>
			</TooltipPrimitive.Positioner>
		</TooltipPrimitive.Portal>
	);
}

export {Tooltip, TooltipContent, TooltipProvider, TooltipTrigger};
