/*
 * No "use client" here on purpose: a plain `<textarea>` with a class, no hooks or handlers, so Server Components
 * can render it (and `InputGroupTextarea` on top of it).
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./textarea.module.css";

export type TextareaProps = ComponentProps<"textarea">;

function Textarea({className, ...props}: TextareaProps) {
	return <textarea data-slot="textarea" className={cn(styles.root, className)} {...props} />;
}

export {Textarea};
