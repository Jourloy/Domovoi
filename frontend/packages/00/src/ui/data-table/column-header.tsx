"use client";
import type {ComponentProps} from "react";
import {ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon, EyeOffIcon} from "lucide-react";
import type {Column, RowData} from "@tanstack/react-table";
import {cn} from "../../utils";
import {Button} from "../button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../dropdown-menu";
import type {DataTableFeatures} from "./features";
import {resolveLabels, type DataTableLabels} from "./labels";
import styles from "./data-table.module.css";

export type DataTableColumnHeaderProps<TData extends RowData, TValue> = Omit<ComponentProps<"div">, "title"> & {
	column: Column<DataTableFeatures, TData, TValue>;
	/** Visible name of the column. */
	title: string;
	/** Replaces texts of the menu; Russian by default. */
	labels?: Partial<DataTableLabels>;
};

/**
 * Value for the `aria-sort` of a header cell (`<th>`): `ascending`, `descending` or `none` for a sortable column,
 * `undefined` (no attribute) for one that cannot be sorted. `DataTable` sets it; do the same in a hand-made table.
 */
export function getAriaSort<TData extends RowData, TValue>(
	column: Column<DataTableFeatures, TData, TValue>
): "ascending" | "descending" | "none" | undefined {
	if (!column.getCanSort()) return undefined;
	const sorted = column.getIsSorted();
	return sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none";
}

/**
 * Header of a sortable column: the title as a button that opens a menu with "По возрастанию", "По убыванию" and (when
 * the column can be hidden) "Скрыть столбец". A column that cannot be sorted shows the plain title. The sort state is
 * on the button in words (`aria-label`), the arrow shows it too; the `<th>` carries `aria-sort` (set by `DataTable`).
 * `columnDef.meta.align = "end"` aligns the header to the end of the line, like the numbers under it.
 */
function DataTableColumnHeader<TData extends RowData, TValue>({
	column,
	title,
	labels,
	className,
	...props
}: DataTableColumnHeaderProps<TData, TValue>) {
	const text = resolveLabels(labels);
	const align = column.columnDef.meta?.align === "end" ? "end" : "start";
	if (!column.getCanSort()) {
		return (
			<div
				data-slot="data-table-column-header"
				data-align={align}
				className={cn(styles.columnHeader, className)}
				{...props}
			>
				{title}
			</div>
		);
	}
	const sorted = column.getIsSorted();
	return (
		<div
			data-slot="data-table-column-header"
			data-align={align}
			data-sorted={sorted || undefined}
			className={cn(styles.columnHeader, className)}
			{...props}
		>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							variant="ghost"
							size="xs"
							className={styles.sortButton}
							aria-label={text.sortBy(title, sorted)}
						/>
					}
				>
					<span>{title}</span>
					{sorted === "desc" ? (
						<ArrowDownIcon strokeWidth={1.5} aria-hidden="true" />
					) : sorted === "asc" ? (
						<ArrowUpIcon strokeWidth={1.5} aria-hidden="true" />
					) : (
						<ChevronsUpDownIcon strokeWidth={1.5} aria-hidden="true" />
					)}
				</DropdownMenuTrigger>
				<DropdownMenuContent align={align === "end" ? "end" : "start"} className={styles.menu}>
					{/* A radio row keeps a Base UI menu open by default; choosing a sort order is done, so it closes. */}
					<DropdownMenuRadioGroup
						value={sorted || ""}
						onValueChange={value => column.toggleSorting(value === "desc")}
					>
						<DropdownMenuRadioItem value="asc" closeOnClick>
							{text.sortAscending}
						</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="desc" closeOnClick>
							{text.sortDescending}
						</DropdownMenuRadioItem>
					</DropdownMenuRadioGroup>
					{sorted ? (
						<DropdownMenuItem onClick={() => column.clearSorting()}>{text.resetSorting}</DropdownMenuItem>
					) : null}
					{column.getCanHide() ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem onClick={() => column.toggleVisibility(false)}>
								<EyeOffIcon strokeWidth={1.5} aria-hidden="true" />
								{text.hideColumn}
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

export {DataTableColumnHeader};
