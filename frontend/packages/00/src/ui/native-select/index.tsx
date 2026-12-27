/*
 * No "use client": a wrapper `<div>`, a native `<select>` and a decorative icon. No hooks, no handlers.
 */
import type {ComponentProps} from "react";
import {ChevronDownIcon} from "lucide-react";
import {cn} from "../../utils";
import styles from "./native-select.module.css";

export type NativeSelectSize = "sm" | "default";
export type NativeSelectProps = Omit<ComponentProps<"select">, "size"> & {
	size?: NativeSelectSize;
};
export type NativeSelectOptionProps = ComponentProps<"option">;
export type NativeSelectOptGroupProps = ComponentProps<"optgroup">;

/**
 * @deprecated Interfaces of 00 have no native lists (00.md section 10.3): take `Select`, or `Combobox` for a long list with search.
 *
 * The browser's own `<select>` in the control box of 00. As in shadcn, `className` goes on the wrapper `<div>`;
 * every other prop (and `ref`) goes on the `<select>`.
 */
function NativeSelect({className, size = "default", ...props}: NativeSelectProps) {
	return (
		<div
			className={cn(styles.wrapper, className)}
			data-slot="native-select-wrapper"
			data-size={size}
		>
			<select data-slot="native-select" data-size={size} className={styles.select} {...props} />
			<ChevronDownIcon
				className={styles.icon}
				strokeWidth={1.5}
				aria-hidden="true"
				data-slot="native-select-icon"
			/>
		</div>
	);
}

function NativeSelectOption({className, ...props}: NativeSelectOptionProps) {
	return (
		<option data-slot="native-select-option" className={cn(styles.option, className)} {...props} />
	);
}

function NativeSelectOptGroup({className, ...props}: NativeSelectOptGroupProps) {
	return (
		<optgroup
			data-slot="native-select-optgroup"
			className={cn(styles.option, className)}
			{...props}
		/>
	);
}

export {NativeSelect, NativeSelectOption, NativeSelectOptGroup};
