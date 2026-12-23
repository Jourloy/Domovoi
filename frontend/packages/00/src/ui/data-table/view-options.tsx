"use client";
import type {ComponentProps} from "react";
import {SlidersHorizontalIcon} from "lucide-react";
import type {Column, RowData} from "@tanstack/react-table";
import {Button} from "../button";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "../dropdown-menu";
import type {DataTableFeatures, DataTableInstance} from "./features";
import {resolveLabels, type DataTableLabels} from "./labels";
import styles from "./data-table.module.css";

export type DataTableViewOptionsProps<TData extends RowData> = Omit<ComponentProps<typeof Button>, "children"> & {
	table: DataTableInstance<TData>;
	/** Replaces texts; Russian by default. */
	labels?: Partial<DataTableLabels>;
};

/** The name of a column for a menu: `meta.label`, else a string header, else the column id. */
export function getColumnLabel<TData extends RowData, TValue>(column: Column<DataTableFeatures, TData, TValue>) {
	const header = column.columnDef.header;
	return column.columnDef.meta?.label ?? (typeof header === "string" ? header : column.id);
}

/**
 * The "Столбцы" button with a menu of checkbox rows that show and hide columns. Columns that cannot be hidden
 * (`enableHiding: false`, the selection and actions columns) are not listed; without any hideable column nothing renders.
 */
function DataTableViewOptions<TData extends RowData>({table, labels, ...props}: DataTableViewOptionsProps<TData>) {
	const text = resolveLabels(labels);
	const columns = table.getAllColumns().filter(column => column.getCanHide());
	if (!columns.length) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={<Button variant="outline" data-slot="data-table-view-options" {...props} />}
			>
				<SlidersHorizontalIcon data-icon="inline-start" strokeWidth={1.5} aria-hidden="true" />
				{text.columns}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className={styles.menu}>
				<DropdownMenuGroup>
					<DropdownMenuLabel>{text.toggleColumns}</DropdownMenuLabel>
					{columns.map(column => (
						<DropdownMenuCheckboxItem
							key={column.id}
							checked={column.getIsVisible()}
							onCheckedChange={value => column.toggleVisibility(!!value)}
						>
							{getColumnLabel(column)}
						</DropdownMenuCheckboxItem>
					))}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export {DataTableViewOptions};
