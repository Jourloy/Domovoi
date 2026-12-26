"use client";
import {useCallback, useEffect, useRef, useState, type ComponentProps, type Ref} from "react";
import {cn} from "../../utils";
import styles from "./table.module.css";
import {uiText} from "../../locale";

export type TableProps = ComponentProps<"table"> & {
	/** Class of the scroll container around `<table>`; `className` goes to the `<table>` itself, as in shadcn. */
	containerClassName?: string;
	/**
	 * Accessible name of the scroll container while the table is wider than it. By default the `aria-label` of the
	 * table, else the text of its `<caption>`, else "Таблица".
	 */
	containerLabel?: string;
};

/** Sets one ref given as an object or as a callback. */
function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
	if (typeof ref === "function") ref(value);
	else if (ref) (ref as {current: T | null}).current = value;
}

/**
 * The table of 00 (00.md section 10.5): a scroll container with a `<table>` inside, thin lines between rows only.
 * While the table is wider than its container, the container scrolls sideways, becomes a focusable labelled region
 * (arrow keys scroll it) and carries `data-overflowing`. Without overflow it is a plain wrapper.
 * Parts: `TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`.
 */
function Table({className, containerClassName, containerLabel, ref, ...props}: TableProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const tableRef = useRef<HTMLTableElement | null>(null);
	const [overflowing, setOverflowing] = useState(false);
	// Is there more table to scroll to before (start) and after (end) the visible part? Drives the edge fade.
	const [edges, setEdges] = useState({start: false, end: false});
	const [label, setLabel] = useState("");
	const ariaLabel = props["aria-label"];
	const ariaLabelledBy = props["aria-labelledby"];

	const measure = useCallback(() => {
		const container = containerRef.current;
		if (!container) return;
		// One pixel of tolerance: fractional widths make scrollWidth exceed clientWidth by a rounding error.
		const hidden = container.scrollWidth - container.clientWidth;
		// scrollLeft is negative in a right-to-left container; its size is what counts.
		const scrolled = Math.abs(container.scrollLeft);
		setOverflowing(hidden > 1);
		setEdges(previous => {
			const next = {start: hidden > 1 && scrolled > 1, end: hidden > 1 && hidden - scrolled > 1};
			return previous.start === next.start && previous.end === next.end ? previous : next;
		});
		setLabel(tableRef.current?.caption?.textContent?.trim() ?? "");
	}, []);

	useEffect(() => {
		measure();
		const container = containerRef.current;
		const table = tableRef.current;
		if (!container || !table || typeof ResizeObserver === "undefined") return;
		// The container changes with the layout, the table with its content (columns shown or hidden, text).
		const observer = new ResizeObserver(measure);
		observer.observe(container);
		observer.observe(table);
		return () => observer.disconnect();
	}, [measure]);

	// One stable callback per `ref`: an inline arrow would detach and attach the consumer's ref on every render.
	const setTable = useCallback(
		(node: HTMLTableElement | null) => {
			tableRef.current = node;
			setRef(ref, node);
		},
		[ref]
	);

	const regionLabel = containerLabel ?? ariaLabel ?? (label || uiText("Таблица"));
	return (
		<div
			ref={containerRef}
			data-slot="table-container"
			data-overflowing={overflowing ? "" : undefined}
			data-edge-start={edges.start ? "" : undefined}
			data-edge-end={edges.end ? "" : undefined}
			onScroll={measure}
			role={overflowing ? "region" : undefined}
			aria-label={overflowing && !ariaLabelledBy ? regionLabel : undefined}
			aria-labelledby={overflowing ? ariaLabelledBy : undefined}
			tabIndex={overflowing ? 0 : undefined}
			className={cn(styles.container, containerClassName)}
		>
			<table
				ref={setTable}
				data-slot="table"
				className={cn(styles.table, className)}
				{...props}
			/>
		</div>
	);
}

export {Table};
