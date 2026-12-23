"use client";

import {useEffect, useRef, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import {startMerge} from "./engine";
import styles from "./merge.module.css";

/**
 * The page (or a part of it) on which surfaces are drops of one liquid (00.md section 20.16). The markup is ordinary HTML with
 * the props of `./props`; the engine only paints under it. Without WebGL 2 the same drops are plain rounded surfaces.
 */
export function AtmosphereMerge({className, children, ...props}: HTMLAttributes<HTMLDivElement>) {
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => (root.current ? startMerge(root.current) : undefined), []);
	return (
		<div {...props} ref={root} className={cn(styles.merge, className)} data-slot="merge">
			{children}
		</div>
	);
}
