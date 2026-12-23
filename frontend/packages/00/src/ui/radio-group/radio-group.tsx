/*
 * No "use client": thin wrappers over Base UI parts (client components themselves), no hooks, so the family stays
 * importable from Server Components.
 */
import {Radio as RadioPrimitive} from "@base-ui/react/radio";
import {RadioGroup as RadioGroupPrimitive} from "@base-ui/react/radio-group";
import {mergeClassName} from "../_internal";
import styles from "./radio-group.module.css";

export type RadioGroupProps<Value = unknown> = RadioGroupPrimitive.Props<Value>;
export type RadioGroupItemProps<Value = unknown> = RadioPrimitive.Root.Props<Value>;

/** Container with `role="radiogroup"`. Name it with `aria-labelledby` or `aria-label` (a legend in a fieldset also works). */
function RadioGroup<Value = unknown>({className, ...props}: RadioGroupProps<Value>) {
	return (
		<RadioGroupPrimitive
			data-slot="radio-group"
			className={mergeClassName(styles.group, className)}
			{...props}
		/>
	);
}

/** One option: a square 20 x 20 with a 44 x 44 hit area. Give it `id` and a `Label` with `htmlFor`. */
function RadioGroupItem<Value = unknown>({className, ...props}: RadioGroupItemProps<Value>) {
	return (
		<RadioPrimitive.Root
			data-slot="radio-group-item"
			className={mergeClassName(styles.item, className)}
			{...props}
		>
			<RadioPrimitive.Indicator data-slot="radio-group-indicator" className={styles.indicator}>
				<span className={styles.dot} />
			</RadioPrimitive.Indicator>
		</RadioPrimitive.Root>
	);
}

export {RadioGroup, RadioGroupItem};
