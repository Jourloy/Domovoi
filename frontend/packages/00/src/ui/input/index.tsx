/*
 * No "use client" here on purpose: Base UI's own Input is a client component, so this wrapper (no hooks, no handlers)
 * stays a plain module and Server Components can render it, `InputGroupInput` included.
 */
import {Input as InputPrimitive} from "@base-ui/react/input";
import {mergeClassName} from "../_internal";
import styles from "./input.module.css";

export type InputProps = InputPrimitive.Props;

/** Single-line field. Inside a Base UI `Field.Root` it picks up the field's validity, touched and dirty state on its own. */
function Input({className, type, ...props}: InputProps) {
	return (
		<InputPrimitive
			type={type}
			data-slot="input"
			className={mergeClassName(styles.root, className)}
			{...props}
		/>
	);
}

export {Input};
