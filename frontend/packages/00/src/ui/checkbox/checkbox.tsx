/*
 * No "use client": a thin wrapper over the Base UI parts (client components themselves), no hooks, so the checkbox
 * stays importable from Server Components. The check and the dash are two plain SVGs; CSS shows the right one.
 */
import {Checkbox as CheckboxPrimitive} from "@base-ui/react/checkbox";
import {MinusIcon} from "lucide-react";
import {CheckIcon} from "../../ui-icons";
import {mergeClassName} from "../_internal";
import styles from "./checkbox.module.css";

export type CheckboxProps = CheckboxPrimitive.Root.Props;

/**
 * Box 20 x 20 with a 44 x 44 hit area. Set `id` and point a `Label` at it with `htmlFor` (Base UI puts the id on the
 * hidden input), or wrap both in a `Label`. `indeterminate` shows a dash and wins over `checked` visually.
 */
function Checkbox({className, ...props}: CheckboxProps) {
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={mergeClassName(styles.root, className)}
			{...props}
		>
			<CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className={styles.indicator}>
				<CheckIcon size={16} className={styles.check} />
				<MinusIcon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" className={styles.dash} />
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
}

export {Checkbox};
