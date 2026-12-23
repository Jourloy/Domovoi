/*
 * No "use client": a thin wrapper over the Base UI parts (client components themselves), no hooks, so the switch
 * stays importable from Server Components.
 */
import {Switch as SwitchPrimitive} from "@base-ui/react/switch";
import {mergeClassName} from "../_internal";
import styles from "./switch.module.css";

export type SwitchSize = "sm" | "default";
export type SwitchProps = SwitchPrimitive.Root.Props & {
	size?: SwitchSize | null;
};

/**
 * On/off control, 44 x 26 (`sm`: 36 x 22) with a 44 px high hit area. It acts at once, so it is for settings that apply
 * immediately; a choice that waits for a "Save" button is a checkbox. Set `id` and point a `Label` at it with `htmlFor`.
 */
function Switch({className, size = "default", ...props}: SwitchProps) {
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			data-size={size ?? "default"}
			className={mergeClassName(styles.root, className)}
			{...props}
		>
			<SwitchPrimitive.Thumb data-slot="switch-thumb" className={styles.thumb} />
		</SwitchPrimitive.Root>
	);
}

export {Switch};
