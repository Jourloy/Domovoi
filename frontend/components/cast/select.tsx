"use client";

import type {ComponentProps} from "react";
import * as select from "@jourloy/00/ui/select";
import {castItem, castLayer} from "./menu-layer";
import styles from "./cast.module.css";

export * from "@jourloy/00/ui/select";

export const SelectContent = castLayer(select.SelectContent);
export const SelectItem = castItem(select.SelectItem);

export interface SelectOption<Value> {
	value: Value;
	label: string;
	disabled?: boolean;
}

/** The common list to choose one value from. It is as wide as its longest option, in a field as wide as the field. */
export function SelectBox<Value extends string | number>({
	options,
	value,
	onChange,
	disabled,
	className,
	...props
}: Omit<ComponentProps<typeof select.SelectTrigger>, "value" | "onChange" | "className" | "children"> & {
	/** A list may be divided into groups with names. */
	options: SelectOption<Value>[] | {label: string; items: SelectOption<Value>[]}[];
	value: Value;
	onChange: (value: Value) => void;
	className?: string;
}) {
	const groups = options.map(option => ("items" in option ? option : {label: "", items: [option]}));
	const all = groups.flatMap(group => group.items);
	const lines = (items: SelectOption<Value>[]) =>
		items.map(item => (
			<SelectItem key={item.value} value={item.value} disabled={item.disabled}>
				{item.label}
			</SelectItem>
		));
	return (
		<select.Select items={all} value={value} disabled={disabled} onValueChange={next => next !== null && onChange(next)}>
			<select.SelectTrigger className={`${styles.select} ${className ?? ""}`} {...props}>
				<span className={styles.value}>
					<select.SelectValue />
					<span className={styles.sizer} aria-hidden="true">
						{all.map(item => (
							<span key={item.value}>{item.label}</span>
						))}
					</span>
				</span>
			</select.SelectTrigger>
			<SelectContent align="start" alignItemWithTrigger={false} className={styles.options}>
				{groups.map(group =>
					group.label ? (
						<select.SelectGroup key={group.label}>
							<select.SelectLabel>{group.label}</select.SelectLabel>
							{lines(group.items)}
						</select.SelectGroup>
					) : (
						lines(group.items)
					)
				)}
			</SelectContent>
		</select.Select>
	);
}
