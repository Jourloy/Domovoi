"use client";
import {useId, useRef, type HTMLAttributes, type ReactNode, type KeyboardEvent} from "react";
import {cn} from "../../utils";
import base from "../../atmosphere-base.module.css";
import styles from "./choice.module.css";
export type AtmosphereChoiceOption = {value: string; label: ReactNode; disabled?: boolean};
export type AtmosphereRadioGroupProps = Omit<HTMLAttributes<HTMLFieldSetElement>, "onChange"> & {
	label: ReactNode;
	name?: string;
	options: readonly AtmosphereChoiceOption[];
	value: string;
	onValueChange: (value: string) => void;
	disabled?: boolean;
	required?: boolean;
	hint?: ReactNode;
	error?: ReactNode;
};
export function AtmosphereRadioGroup({
	label,
	name,
	options,
	value,
	onValueChange,
	disabled,
	required,
	hint,
	error,
	className,
	...props
}: AtmosphereRadioGroupProps) {
	const id = useId();
	return (
		<fieldset
			{...props}
			disabled={disabled}
			aria-describedby={
				[props["aria-describedby"], hint ? `${id}-hint` : null, error ? `${id}-error` : null]
					.filter(Boolean)
					.join(" ") || undefined
			}
			className={cn(base.base, styles.group, className)}
		>
			<legend className={styles.legend}>{label}</legend>
			<div className={styles.options}>
				{options.map(option => (
					<label className={styles.option} key={option.value}>
						<input
							type="radio"
							name={name ?? id}
							value={option.value}
							checked={value === option.value}
							required={required}
							aria-invalid={!!error || undefined}
							disabled={option.disabled}
							onChange={() => onValueChange(option.value)}
						/>
						<span>{option.label}</span>
					</label>
				))}
			</div>
			{hint && (
				<div id={`${id}-hint`} className={styles.hint}>
					{hint}
				</div>
			)}
			{error && (
				<div id={`${id}-error`} className={styles.error}>
					{error}
				</div>
			)}
		</fieldset>
	);
}
export type AtmosphereSegmentedControlProps = AtmosphereRadioGroupProps;
export function AtmosphereSegmentedControl({className, ...props}: AtmosphereSegmentedControlProps) {
	return <AtmosphereRadioGroup {...props} className={cn(styles.segmented, className)} />;
}
export type AtmosphereFilterGroupProps = Omit<HTMLAttributes<HTMLDivElement>, "onChange"> & {
	label: string;
	options: readonly AtmosphereChoiceOption[];
	values: readonly string[];
	onValuesChange: (values: string[]) => void;
};
export function AtmosphereFilterGroup({
	label,
	options,
	values,
	onValuesChange,
	className,
	...props
}: AtmosphereFilterGroupProps) {
	return (
		<div
			{...props}
			role="group"
			aria-label={label}
			className={cn(base.base, styles.filters, className)}
		>
			{options.map(option => (
				<button
					key={option.value}
					type="button"
					className={styles.tab}
					disabled={option.disabled}
					aria-pressed={values.includes(option.value)}
					onClick={() =>
						onValuesChange(
							values.includes(option.value)
								? values.filter(v => v !== option.value)
								: [...values, option.value]
						)
					}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}
export type AtmosphereTab = AtmosphereChoiceOption & {content: ReactNode};
export type AtmosphereTabsProps = Omit<HTMLAttributes<HTMLDivElement>, "onChange"> & {
	label: string;
	tabs: readonly AtmosphereTab[];
	value: string;
	onValueChange: (value: string) => void;
};
export function AtmosphereTabs({
	label,
	tabs,
	value,
	onValueChange,
	className,
	...props
}: AtmosphereTabsProps) {
	const id = useId();
	const refs = useRef<(HTMLButtonElement | null)[]>([]);
	const enabled = tabs.map((t, i) => (t.disabled ? -1 : i)).filter(i => i >= 0);
	const selected = tabs.findIndex(t => t.value === value && !t.disabled);
	const active = selected >= 0 ? selected : (enabled[0] ?? -1);
	function keydown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
		let target: number | undefined;
		const at = enabled.indexOf(index);
		if (event.key === "ArrowRight") target = enabled[(at + 1) % enabled.length];
		else if (event.key === "ArrowLeft") target = enabled[(at - 1 + enabled.length) % enabled.length];
		else if (event.key === "Home") target = enabled[0];
		else if (event.key === "End") target = enabled[enabled.length - 1];
		else return;
		event.preventDefault();
		if (target !== undefined) {
			refs.current[target]?.focus();
			onValueChange(tabs[target]!.value);
		}
	}
	return (
		<div {...props} className={cn(base.base, className)}>
			<div role="tablist" aria-label={label} className={styles.filters}>
				{tabs.map((tab, i) => (
					<button
						key={tab.value}
						ref={element => {
							refs.current[i] = element;
						}}
						id={`${id}-tab-${i}`}
						type="button"
						role="tab"
						aria-selected={i === active}
						aria-controls={`${id}-panel-${i}`}
						tabIndex={i === active ? 0 : -1}
						disabled={tab.disabled}
						className={styles.tab}
						onKeyDown={event => keydown(event, i)}
						onClick={() => onValueChange(tab.value)}
					>
						{tab.label}
					</button>
				))}
			</div>
			{tabs.map((tab, i) => (
				<div
					key={tab.value}
					role="tabpanel"
					id={`${id}-panel-${i}`}
					aria-labelledby={`${id}-tab-${i}`}
					hidden={i !== active}
					tabIndex={0}
					className={styles.panel}
				>
					{tab.content}
				</div>
			))}
		</div>
	);
}
