"use client";

import {useEffect, useRef, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import {startCast} from "./engine";
import styles from "./cast.module.css";

/**
 * The page (or a part of it) on which surfaces are cast of one material: related figures grow together, and all coloured ones are
 * windows to one field of colour (00.md section 20.17). The markup is ordinary HTML with the props of `./props`; the engine only
 * paints under it. Without WebGL 2 the same figures are square surfaces of the core.
 *
 * `ripple` sends a ring over the page from every press. It is for public pages, where presses are rare: on a working screen it
 * gets in the way.
 */
export function AtmosphereCast({className, children, ripple = false, ...props}: HTMLAttributes<HTMLDivElement> & {ripple?: boolean}) {
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => (root.current ? startCast(root.current, ripple) : undefined), [ripple]);
	return (
		<div {...props} ref={root} className={cn(styles.cast, className)} data-slot="cast">
			{children}
		</div>
	);
}
