/*
 * No "use client": two plain `<kbd>` elements with classes. Server Components render them, tooltips and menus include them.
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./kbd.module.css";

export type KbdProps = ComponentProps<"kbd">;
export type KbdGroupProps = ComponentProps<"kbd">;

/** One key: `<Kbd>Ctrl</Kbd>`. A combination is several keys in a `KbdGroup`. */
function Kbd({className, ...props}: KbdProps) {
	return <kbd data-slot="kbd" className={cn(styles.root, className)} {...props} />;
}

/** Keys of one combination. shadcn renders it as a `<kbd>` too: a `<kbd>` inside a `<kbd>` is the HTML pattern for "press these together". */
function KbdGroup({className, ...props}: KbdGroupProps) {
	return <kbd data-slot="kbd-group" className={cn(styles.group, className)} {...props} />;
}

export {Kbd, KbdGroup};
