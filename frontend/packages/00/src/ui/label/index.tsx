import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./label.module.css";

/** A native `<label>`: associate it with a control through `htmlFor` or by wrapping the control. */
function Label({className, ...props}: ComponentProps<"label">) {
	return <label data-slot="label" className={cn(styles.root, className)} {...props} />;
}

export {Label};
