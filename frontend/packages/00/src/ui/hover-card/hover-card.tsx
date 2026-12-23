"use client";
import {useDirection} from "@base-ui/react/direction-provider";
import {PreviewCard as PreviewCardPrimitive} from "@base-ui/react/preview-card";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./hover-card.module.css";

export type HoverCardProps = PreviewCardPrimitive.Root.Props;
export type HoverCardTriggerProps = PreviewCardPrimitive.Trigger.Props;
export type HoverCardContentProps = PreviewCardPrimitive.Popup.Props &
	Pick<PreviewCardPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;

/** Groups the parts of a hover card. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const HoverCard = PreviewCardPrimitive.Root;

/** Renders an `<a>` (Base UI Preview Card): give it an `href`, or compose another link with `render`. */
function HoverCardTrigger(props: HoverCardTriggerProps) {
	return <PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />;
}

function HoverCardContent({
	className,
	side = "bottom",
	sideOffset = 4,
	align = "center",
	alignOffset = 4,
	...props
}: HoverCardContentProps) {
	const container = usePortalContainer();
	// The direction Base UI places logical sides by, repeated for the shared enter and exit motion.
	const direction = useDirection();
	return (
		<PreviewCardPrimitive.Portal data-slot="hover-card-portal" container={container}>
			<PreviewCardPrimitive.Positioner
				align={align}
				alignOffset={alignOffset}
				side={side}
				sideOffset={sideOffset}
				className={styles.positioner}
			>
				<PreviewCardPrimitive.Popup
					data-slot="hover-card-content"
					data-direction={direction}
					className={mergeClassName(styles.content, className)}
					{...props}
				/>
			</PreviewCardPrimitive.Positioner>
		</PreviewCardPrimitive.Portal>
	);
}

export {HoverCard, HoverCardContent, HoverCardTrigger};
