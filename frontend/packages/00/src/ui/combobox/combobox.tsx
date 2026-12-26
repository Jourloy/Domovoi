"use client";
import {useRef, type ComponentProps} from "react";
import {Combobox as ComboboxPrimitive} from "@base-ui/react/combobox";
import {CheckIcon, ChevronDownIcon, XIcon} from "lucide-react";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import {Button} from "../button";
import {InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput} from "../input-group";
import styles from "./combobox.module.css";
import {uiText} from "../../locale";

/*
 * "use client": ComboboxContent reads the portal container and `useComboboxAnchor` is a hook. Every part is exported
 * from this one module; `index.tsx` only re-exports.
 */

/** Groups the parts of a combobox. Keeps Base UI's generics: item, value and `multiple` types are inferred from `items`. */
const Combobox = ComboboxPrimitive.Root;
export type ComboboxProps<
	Value = unknown,
	Multiple extends boolean | undefined = false,
	Item = Value,
> = ComboboxPrimitive.Root.Props<Value, Multiple, Item>;

export type ComboboxValueProps = ComboboxPrimitive.Value.Props;
export type ComboboxTriggerProps = ComboboxPrimitive.Trigger.Props;
export type ComboboxClearProps = ComboboxPrimitive.Clear.Props;
export type ComboboxInputProps = Omit<ComboboxPrimitive.Input.Props, "className"> & {
	/** Class of the frame around the field (the group), not of the `<input>` itself, as in shadcn. */
	className?: string;
	/** Draws the chevron button that opens the list. Default `true`. */
	showTrigger?: boolean;
	/** Draws the clear button while a value is chosen. Default `false`. It replaces the chevron button. */
	showClear?: boolean;
	/** Accessible name of the chevron button. Default «Открыть список». */
	triggerLabel?: string;
	/** Accessible name of the clear button. Default «Очистить». */
	clearLabel?: string;
};
export type ComboboxContentProps = ComboboxPrimitive.Popup.Props &
	Pick<ComboboxPrimitive.Positioner.Props, "side" | "align" | "sideOffset" | "alignOffset" | "anchor">;
export type ComboboxListProps = ComboboxPrimitive.List.Props;
export type ComboboxItemProps = ComboboxPrimitive.Item.Props;
export type ComboboxGroupProps = ComboboxPrimitive.Group.Props;
export type ComboboxLabelProps = ComboboxPrimitive.GroupLabel.Props;
export type ComboboxCollectionProps = ComboboxPrimitive.Collection.Props;
export type ComboboxEmptyProps = ComboboxPrimitive.Empty.Props;
export type ComboboxSeparatorProps = ComboboxPrimitive.Separator.Props;
export type ComboboxChipsProps = ComponentProps<typeof ComboboxPrimitive.Chips>;
export type ComboboxChipProps = ComboboxPrimitive.Chip.Props & {
	/** Draws the remove button inside the chip. Default `true`. */
	showRemove?: boolean;
	/** Accessible name of the remove button. Default «Убрать «текст чипа»» for a text chip, «Убрать» otherwise. */
	removeLabel?: string;
};
export type ComboboxChipsInputProps = ComboboxPrimitive.Input.Props;

/** The selected value (or the placeholder) as text. Renders no element of its own; the slot is kept for shadcn parity. */
function ComboboxValue(props: ComboboxValueProps) {
	return <ComboboxPrimitive.Value data-slot="combobox-value" {...props} />;
}

/**
 * A button that opens the list. As a standalone trigger (`render={<Button variant="outline" />}`) it shows the chosen
 * value and the input lives inside `ComboboxContent`; inside `ComboboxInput` it is the chevron button.
 */
function ComboboxTrigger({className, children, ...props}: ComboboxTriggerProps) {
	return (
		<ComboboxPrimitive.Trigger
			data-slot="combobox-trigger"
			className={mergeClassName(styles.trigger, className)}
			{...props}
		>
			{children}
			<ChevronDownIcon
				size={20}
				strokeWidth={1.5}
				aria-hidden="true"
				className={styles.triggerIcon}
			/>
		</ComboboxPrimitive.Trigger>
	);
}

/** Clears the chosen value; it appears only while there is something to clear. Always inside an addon of the field. */
function ComboboxClear({className, "aria-label": ariaLabel = uiText("Очистить"), ...props}: ComboboxClearProps) {
	return (
		<ComboboxPrimitive.Clear
			data-slot="combobox-clear"
			aria-label={ariaLabel}
			render={<InputGroupButton variant="ghost" size="icon-xs" />}
			className={mergeClassName(styles.clear, className)}
			{...props}
		>
			<XIcon size={20} strokeWidth={1.5} aria-hidden="true" />
		</ComboboxPrimitive.Clear>
	);
}

/**
 * The field: an `InputGroup` frame with the `<input>`, the chevron button and, optionally, the clear button. Children
 * (usually an `InputGroupAddon` with an icon) go after the field inside the frame. The frame is the anchor of the list,
 * so the list is as wide as the whole field, buttons included.
 */
function ComboboxInput({
	className,
	children,
	disabled = false,
	showTrigger = true,
	showClear = false,
	triggerLabel = uiText("Открыть список"),
	clearLabel = uiText("Очистить"),
	...props
}: ComboboxInputProps) {
	return (
		<ComboboxPrimitive.InputGroup render={<InputGroup />} className={cn(styles.field, className)}>
			<ComboboxPrimitive.Input render={<InputGroupInput disabled={disabled} />} {...props} />
			<InputGroupAddon align="inline-end" className={styles.addon}>
				{showTrigger ? (
					<InputGroupButton
						size="icon-xs"
						variant="ghost"
						render={<ComboboxTrigger />}
						data-slot="input-group-button"
						className={styles.fieldTrigger}
						disabled={disabled}
						aria-label={triggerLabel}
					/>
				) : null}
				{showClear ? <ComboboxClear disabled={disabled} aria-label={clearLabel} /> : null}
			</InputGroupAddon>
			{children}
		</ComboboxPrimitive.InputGroup>
	);
}

/** The list layer: portal, positioner and popup. `anchor` (a ref from `useComboboxAnchor`) points it at the chips box. */
function ComboboxContent({
	className,
	side = "bottom",
	sideOffset = 6,
	align = "start",
	alignOffset = 0,
	anchor,
	...props
}: ComboboxContentProps) {
	const container = usePortalContainer();
	return (
		<ComboboxPrimitive.Portal container={container}>
			<ComboboxPrimitive.Positioner
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
				anchor={anchor}
				className={styles.positioner}
			>
				<ComboboxPrimitive.Popup
					data-slot="combobox-content"
					data-chips={!!anchor}
					className={mergeClassName(styles.content, className)}
					{...props}
				/>
			</ComboboxPrimitive.Positioner>
		</ComboboxPrimitive.Portal>
	);
}

function ComboboxList({className, ...props}: ComboboxListProps) {
	return (
		<ComboboxPrimitive.List
			data-slot="combobox-list"
			className={mergeClassName(styles.list, className)}
			{...props}
		/>
	);
}

function ComboboxItem({className, children, ...props}: ComboboxItemProps) {
	return (
		<ComboboxPrimitive.Item
			data-slot="combobox-item"
			className={mergeClassName(styles.item, className)}
			{...props}
		>
			{children}
			<ComboboxPrimitive.ItemIndicator render={<span className={styles.indicator} />}>
				<CheckIcon size={20} strokeWidth={1.5} aria-hidden="true" />
			</ComboboxPrimitive.ItemIndicator>
		</ComboboxPrimitive.Item>
	);
}

function ComboboxGroup({className, ...props}: ComboboxGroupProps) {
	return (
		<ComboboxPrimitive.Group
			data-slot="combobox-group"
			className={mergeClassName(styles.group, className)}
			{...props}
		/>
	);
}

/** Caption of a group of items (shadcn names it `ComboboxLabel`; it is Base UI's `GroupLabel`). */
function ComboboxLabel({className, ...props}: ComboboxLabelProps) {
	return (
		<ComboboxPrimitive.GroupLabel
			data-slot="combobox-label"
			className={mergeClassName(styles.label, className)}
			{...props}
		/>
	);
}

/** Renders the items of one group; used inside `ComboboxGroup items={…}` when the list is grouped. */
function ComboboxCollection(props: ComboboxCollectionProps) {
	return <ComboboxPrimitive.Collection data-slot="combobox-collection" {...props} />;
}

/** Text shown instead of the list when the search finds nothing. Default «Ничего не найдено». */
function ComboboxEmpty({className, children = uiText("Ничего не\u00a0найдено"), ...props}: ComboboxEmptyProps) {
	return (
		<ComboboxPrimitive.Empty
			data-slot="combobox-empty"
			className={mergeClassName(styles.empty, className)}
			{...props}
		>
			{children}
		</ComboboxPrimitive.Empty>
	);
}

function ComboboxSeparator({className, ...props}: ComboboxSeparatorProps) {
	return (
		<ComboboxPrimitive.Separator
			data-slot="combobox-separator"
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

/** The box of a multiple combobox: chips and the search field in one frame. Pass a ref from `useComboboxAnchor` to anchor the list to it. */
function ComboboxChips({className, ...props}: ComboboxChipsProps) {
	return (
		<ComboboxPrimitive.Chips
			data-slot="combobox-chips"
			className={mergeClassName(styles.chips, className)}
			{...props}
		/>
	);
}

function ComboboxChip({
	className,
	children,
	showRemove = true,
	removeLabel,
	...props
}: ComboboxChipProps) {
	return (
		<ComboboxPrimitive.Chip
			data-slot="combobox-chip"
			className={mergeClassName(styles.chip, className)}
			{...props}
		>
			{children}
			{showRemove ? (
				<ComboboxPrimitive.ChipRemove
					render={<Button variant="ghost" size="icon-xs" />}
					className={styles.chipRemove}
					data-slot="combobox-chip-remove"
					aria-label={
						removeLabel ?? (typeof children === "string" ? uiText("Убрать «{item}»", {item: children}) : uiText("Убрать"))
					}
				>
					<XIcon size={16} strokeWidth={1.5} aria-hidden="true" />
				</ComboboxPrimitive.ChipRemove>
			) : null}
		</ComboboxPrimitive.Chip>
	);
}

function ComboboxChipsInput({className, ...props}: ComboboxChipsInputProps) {
	return (
		<ComboboxPrimitive.Input
			data-slot="combobox-chip-input"
			className={mergeClassName(styles.chipInput, className)}
			{...props}
		/>
	);
}

/** A ref for the element the list is anchored to: `<ComboboxChips ref={anchor}>` plus `<ComboboxContent anchor={anchor}>`. */
function useComboboxAnchor() {
	return useRef<HTMLDivElement | null>(null);
}

export {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxClear,
	ComboboxCollection,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxGroup,
	ComboboxInput,
	ComboboxItem,
	ComboboxLabel,
	ComboboxList,
	ComboboxSeparator,
	ComboboxTrigger,
	ComboboxValue,
	useComboboxAnchor,
};
