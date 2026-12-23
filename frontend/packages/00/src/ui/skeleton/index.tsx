/*
 * No "use client": a plain `<div>` with a class.
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./skeleton.module.css";

export type SkeletonProps = ComponentProps<"div">;

/**
 * A placeholder block for content that is loading. It has no size of its own: give it `className` with a width and a
 * height. It is decorative (empty), so the busy state belongs to the container: `aria-busy` and a status text.
 */
function Skeleton({className, ...props}: SkeletonProps) {
	return <div data-slot="skeleton" className={cn(styles.root, className)} {...props} />;
}

export {Skeleton};
