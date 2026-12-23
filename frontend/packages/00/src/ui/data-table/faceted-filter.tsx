"use client";
import type {ComponentType, ReactNode} from "react";
import {CirclePlusIcon} from "lucide-react";
import type {Column, RowData} from "@tanstack/react-table";
import {Badge} from "../badge";
import {Button} from "../button";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../dropdown-menu";
import type {DataTableFeatures} from "./features";
import {resolveLabels, type DataTableLabels} from "./labels";
import styles from "./data-table.module.css";

export type DataTableFacetedFilterOption = {
	label: string;
	value: string;
	/** A decorative icon before the label. */
	icon?: ComponentType<{className?: string; "aria-hidden"?: boolean | "true"}>;
};

export type DataTableFacetedFilterProps<TData extends RowData, TValue> = {
	column: Column<DataTableFeatures, TData, TValue>;
	/** Name of the filter on the button and in the menu. */
	title: string;
	options: DataTableFacetedFilterOption[];
	labels?: Partial<DataTableLabels>;
	/** Extra content after the title on the button. */
	children?: ReactNode;
};

/**
 * "Status is one of ...": a button with a menu of checkbox rows, each with the number of rows it matches. The column
 * needs `filterFn: "inValues"` (registered in `dataTableFeatures`). The button shows how many values are chosen;
 * "Сбросить фильтр" clears them. Counts come from the faceted row model and respect the other filters.
 */
function DataTableFacetedFilter<TData extends RowData, TValue>({
	column,
	title,
	options,
	labels,
	children,
}: DataTableFacetedFilterProps<TData, TValue>) {
	const text = resolveLabels(labels);
	const facets = column.getFacetedUniqueValues();
	const value = column.getFilterValue();
	const selected = new Set<string>(Array.isArray(value) ? (value as string[]) : []);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" data-slot="data-table-faceted-filter" />}>
				<CirclePlusIcon data-icon="inline-start" strokeWidth={1.5} aria-hidden="true" />
				{title}
				{selected.size > 0 ? (
					<>
						<Badge variant="secondary" className={styles.facetBadge} aria-hidden="true">
							{selected.size}
						</Badge>
						{/* A bare badge (a span without a role) cannot carry an aria-label: the count is said in hidden text. */}
						<span className={styles.srOnly}>{text.filtered(selected.size)}</span>
					</>
				) : null}
				{children}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className={styles.menu}>
				<DropdownMenuGroup>
					<DropdownMenuLabel>{title}</DropdownMenuLabel>
					{options.map(option => {
						const Icon = option.icon;
						return (
							<DropdownMenuCheckboxItem
								key={option.value}
								checked={selected.has(option.value)}
								onCheckedChange={checked => {
									const next = new Set(selected);
									if (checked) next.add(option.value);
									else next.delete(option.value);
									column.setFilterValue(next.size ? Array.from(next) : undefined);
								}}
							>
								{Icon ? <Icon aria-hidden="true" /> : null}
								<span className={styles.facetLabel}>{option.label}</span>
								<span className={styles.facetCount}>{facets.get(option.value) ?? 0}</span>
							</DropdownMenuCheckboxItem>
						);
					})}
				</DropdownMenuGroup>
				{selected.size > 0 ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={() => column.setFilterValue(undefined)}>
							{text.resetFilter}
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export {DataTableFacetedFilter};
