/*
 * Class names of the trigger plate, for elements that must look like a trigger without opening anything, in the first
 * place a top-level link of the bar: `<NavigationMenuLink className={navigationMenuTriggerStyle()} />`.
 * No "use client", no React: callable from Server Components (shadcn exports the same helper).
 */
import {cn} from "../../utils";
import styles from "./navigation-menu.module.css";

export function navigationMenuTriggerStyle({className}: {className?: string} = {}) {
	return cn(styles.trigger, className);
}
