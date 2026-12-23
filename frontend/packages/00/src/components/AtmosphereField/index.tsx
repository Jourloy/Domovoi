"use client";
import {
	createContext,
	useContext,
	useId,
	type ComponentPropsWithRef,
	type HTMLAttributes,
	type ReactNode,
} from "react";
import {cn} from "../../utils";
import base from "../../atmosphere-base.module.css";
import styles from "./field.module.css";
import {SelectControl as EnhancedSelect} from "./select-control";
type FieldState = {id: string; describedBy?: string; invalid?: boolean};
const FieldContext = createContext<FieldState | null>(null);
export type AtmosphereFieldProps = HTMLAttributes<HTMLDivElement> & {
	label: ReactNode;
	hint?: ReactNode;
	error?: ReactNode;
	controlId?: string;
	required?: boolean;
};
export function AtmosphereField({
	label,
	hint,
	error,
	controlId,
	required,
	className,
	children,
	...props
}: AtmosphereFieldProps) {
	const generated = useId();
	const id = controlId ?? generated;
	const describedBy =
		[hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") ||
		undefined;
	return (
		<FieldContext.Provider value={{id, describedBy, invalid: !!error}}>
			<div {...props} className={cn(base.base, styles.field, className)}>
				<label htmlFor={id} className={styles.label}>
					{label}
					{required && <span aria-hidden="true"> *</span>}
				</label>
				{children}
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
			</div>
		</FieldContext.Provider>
	);
}
type FieldOptions = {label?: ReactNode; hint?: ReactNode; error?: ReactNode};
function useControl(
	id: string | undefined,
	describedBy: string | undefined,
	invalid: ComponentPropsWithRef<"input">["aria-invalid"]
) {
	const field = useContext(FieldContext);
	return {
		id: id ?? field?.id,
		"aria-describedby": [describedBy, field?.describedBy].filter(Boolean).join(" ") || undefined,
		"aria-invalid": invalid ?? field?.invalid,
	};
}
export type AtmosphereInputProps = ComponentPropsWithRef<"input"> & FieldOptions;
function InputControl({
	className,
	id,
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	...props
}: ComponentPropsWithRef<"input">) {
	const control = useControl(id, describedBy, invalid);
	return <input {...props} {...control} className={cn(base.base, styles.control, className)} />;
}
export function AtmosphereInput({label, hint, error, id, required, ...props}: AtmosphereInputProps) {
	return label != null ? (
		<AtmosphereField label={label} hint={hint} error={error} controlId={id} required={required}>
			<InputControl {...props} required={required} />
		</AtmosphereField>
	) : (
		<InputControl {...props} id={id} required={required} />
	);
}
export type AtmosphereTextareaProps = ComponentPropsWithRef<"textarea"> & FieldOptions;
function TextareaControl({
	className,
	id,
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	...props
}: ComponentPropsWithRef<"textarea">) {
	const control = useControl(id, describedBy, invalid);
	return (
		<textarea
			{...props}
			{...control}
			className={cn(base.base, styles.control, styles.textarea, className)}
		/>
	);
}
export function AtmosphereTextarea({
	label,
	hint,
	error,
	id,
	required,
	...props
}: AtmosphereTextareaProps) {
	return label != null ? (
		<AtmosphereField label={label} hint={hint} error={error} controlId={id} required={required}>
			<TextareaControl {...props} required={required} />
		</AtmosphereField>
	) : (
		<TextareaControl {...props} id={id} required={required} />
	);
}
export type AtmosphereSelectOption = {value: string; label: string; disabled?: boolean};
export type AtmosphereSelectProps = ComponentPropsWithRef<"select"> &
	FieldOptions & {options?: readonly AtmosphereSelectOption[]};
function SelectControl({
	className,
	id,
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	options,
	children,
	...props
}: Omit<AtmosphereSelectProps, "label" | "hint" | "error">) {
	const control = useControl(id, describedBy, invalid);
	return (
		<EnhancedSelect {...props} {...control} className={className} options={options}>
			{children}
		</EnhancedSelect>
	);
}
export function AtmosphereSelect({label, hint, error, id, required, ...props}: AtmosphereSelectProps) {
	return label != null ? (
		<AtmosphereField label={label} hint={hint} error={error} controlId={id} required={required}>
			<SelectControl {...props} required={required} />
		</AtmosphereField>
	) : (
		<SelectControl {...props} id={id} required={required} />
	);
}
export type AtmosphereCheckboxProps = Omit<ComponentPropsWithRef<"input">, "type" | "children"> & {
	label: ReactNode;
	hint?: ReactNode;
	error?: ReactNode;
};
function Toggle({label, hint, error, id, className, role, ...props}: AtmosphereCheckboxProps) {
	const generated = useId();
	const controlId = id ?? generated;
	const description =
		[
			props["aria-describedby"],
			hint ? `${controlId}-hint` : null,
			error ? `${controlId}-error` : null,
		]
			.filter(Boolean)
			.join(" ") || undefined;
	return (
		<div className={cn(base.base, styles.field, className)}>
			<label className={styles.toggleLabel} htmlFor={controlId}>
				<input
					{...props}
					id={controlId}
					type="checkbox"
					role={role}
					aria-describedby={description}
					aria-invalid={props["aria-invalid"] ?? !!error}
					className={role === "switch" ? styles.switch : styles.checkbox}
				/>
				<span>{label}</span>
			</label>
			{hint && (
				<div id={`${controlId}-hint`} className={styles.hint}>
					{hint}
				</div>
			)}
			{error && (
				<div id={`${controlId}-error`} className={styles.error}>
					{error}
				</div>
			)}
		</div>
	);
}
export function AtmosphereCheckbox(props: AtmosphereCheckboxProps) {
	return <Toggle {...props} />;
}
export type AtmosphereSwitchProps = Omit<AtmosphereCheckboxProps, "role">;
export function AtmosphereSwitch(props: AtmosphereSwitchProps) {
	return <Toggle {...props} role="switch" />;
}
