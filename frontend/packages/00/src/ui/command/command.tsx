"use client";
import {
	useCallback,
	type ComponentProps,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
} from "react";
import {Command as CommandPrimitive} from "cmdk";
import {CheckIcon, SearchIcon} from "lucide-react";
import {cn} from "../../utils";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "../dialog";
import {InputGroup, InputGroupAddon} from "../input-group";
import styles from "./command.module.css";
import {uiText} from "../../locale";

/*
 * "use client": `Command` keeps a ref to mark the input modality, and the dialog around it is a client component. All
 * parts are exported from this one module; `index.tsx` only re-exports.
 */

export type CommandProps = ComponentProps<typeof CommandPrimitive>;
export type CommandDialogProps = Omit<ComponentProps<typeof Dialog>, "children"> & {
	/** Title read by assistive technology; it is not drawn. Default «Командное меню». */
	title?: string;
	/** Description read by assistive technology; it is not drawn. Default «Введите команду или начните поиск». */
	description?: string;
	className?: string;
	/** Draws the corner close button. Default `false`: a palette closes with Escape and a click outside. */
	showCloseButton?: boolean;
	children: ReactNode;
};
export type CommandInputProps = ComponentProps<typeof CommandPrimitive.Input>;
export type CommandListProps = ComponentProps<typeof CommandPrimitive.List>;
export type CommandEmptyProps = ComponentProps<typeof CommandPrimitive.Empty>;
export type CommandGroupProps = ComponentProps<typeof CommandPrimitive.Group>;
export type CommandSeparatorProps = ComponentProps<typeof CommandPrimitive.Separator>;
export type CommandItemProps = ComponentProps<typeof CommandPrimitive.Item>;
export type CommandShortcutProps = ComponentProps<"span">;

/** A modifier alone is not a key press that changes who is driving: Ctrl+K held down must not switch the ring on. */
const modifierKeys = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

/**
 * The command menu: a search field and a list that filters as you type (cmdk). The root is a flex column that clips its
 * rows; frame it with `className` (`border`) when it stands on the page, and open it in `CommandDialog`
 * for a palette. The keyboard is cmdk's: Arrow Up and Down, Home, End, Enter; `loop` wraps around the ends.
 */
function Command({className, ref, onKeyDown, onPointerMove, label = uiText("Команды"), ...props}: CommandProps) {
	// The modality is written straight to the DOM: switching it must not re-render the whole menu on every key.
	const setRef = useCallback(
		(node: HTMLDivElement | null) => {
			if (typeof ref === "function") ref(node);
			else if (ref) (ref as {current: HTMLDivElement | null}).current = node;
		},
		[ref]
	);
	function mark(event: {currentTarget: HTMLElement}, value: "keyboard" | "pointer") {
		if (event.currentTarget.getAttribute("data-modality") !== value) {
			event.currentTarget.setAttribute("data-modality", value);
		}
	}
	return (
		<CommandPrimitive
			data-slot="command"
			ref={setRef}
			label={label}
			className={cn(styles.root, className)}
			onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
				onKeyDown?.(event);
				// Typing a query counts too: the first match is the row Enter will run, so it needs the ring as much as an arrow-key move.
				if (!modifierKeys.has(event.key)) mark(event, "keyboard");
			}}
			onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
				onPointerMove?.(event);
				mark(event, "pointer");
			}}
			{...props}
		/>
	);
}

/**
 * A command palette: `Command` in a `Dialog` (the library one, so it sits on layer 60 with the dialog backdrop). The
 * dialog has an invisible title and description for assistive technology; the `Command` goes inside as `children`.
 */
function CommandDialog({
	title = uiText("Командное меню"),
	description = uiText("Введите команду или начните поиск"),
	children,
	className,
	showCloseButton = false,
	...props
}: CommandDialogProps) {
	return (
		<Dialog {...props}>
			<DialogContent className={cn(styles.dialog, className)} showCloseButton={showCloseButton}>
				<DialogHeader className={styles.hidden}>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				{children}
			</DialogContent>
		</Dialog>
	);
}

/** The search field: an `InputGroup` frame with a magnifier. cmdk gives it `role="combobox"`; give it a `placeholder`. */
function CommandInput({className, ...props}: CommandInputProps) {
	return (
		<div data-slot="command-input-wrapper" className={styles.inputWrapper}>
			<InputGroup className={styles.inputGroup}>
				<CommandPrimitive.Input
					data-slot="command-input"
					className={cn(styles.input, className)}
					{...props}
				/>
				<InputGroupAddon>
					<SearchIcon size={20} strokeWidth={1.5} aria-hidden="true" />
				</InputGroupAddon>
			</InputGroup>
		</div>
	);
}

/** The scrolling list. cmdk names it «Suggestions» by default; here the default is «Результаты». */
function CommandList({className, label = uiText("Результаты"), ...props}: CommandListProps) {
	return (
		<CommandPrimitive.List
			data-slot="command-list"
			label={label}
			className={cn(styles.list, className)}
			{...props}
		/>
	);
}

/** Shown instead of the rows when the search finds nothing. Default text «Ничего не найдено». */
function CommandEmpty({className, children = uiText("Ничего не\u00a0найдено"), ...props}: CommandEmptyProps) {
	return (
		<CommandPrimitive.Empty
			data-slot="command-empty"
			className={cn(styles.empty, className)}
			{...props}
		>
			{children}
		</CommandPrimitive.Empty>
	);
}

/** A group of rows under a `heading`. A group with no visible row hides together with its heading. */
function CommandGroup({className, ...props}: CommandGroupProps) {
	return (
		<CommandPrimitive.Group
			data-slot="command-group"
			className={cn(styles.group, className)}
			{...props}
		/>
	);
}

/**
 * A line between groups. cmdk gives it `role="separator"` and puts it straight into the `listbox`, where ARIA allows only
 * options and groups (axe: aria-required-children), and the line says nothing a screen reader needs, so it is hidden from
 * assistive technology. Pass `aria-hidden={false}` to bring it back.
 */
function CommandSeparator({className, ...props}: CommandSeparatorProps) {
	return (
		<CommandPrimitive.Separator
			data-slot="command-separator"
			aria-hidden="true"
			className={cn(styles.separator, className)}
			{...props}
		/>
	);
}

/**
 * One row. `value` and `keywords` decide what the search matches (the text of the row by default), `onSelect` runs on
 * click and Enter, `disabled` makes the row unreachable. `data-checked="true"` shows a check at the end of the row and
 * sets `aria-checked`, so the chosen row is also named as chosen (cmdk's `aria-selected` only marks the active row).
 */
function CommandItem({className, children, ...props}: CommandItemProps) {
	const checked = (props as Record<string, unknown>)["data-checked"];
	return (
		<CommandPrimitive.Item
			data-slot="command-item"
			aria-checked={checked === true || checked === "true" ? true : undefined}
			className={cn(styles.item, className)}
			{...props}
		>
			{children}
			<CheckIcon size={20} strokeWidth={1.5} aria-hidden="true" className={styles.check} />
		</CommandPrimitive.Item>
	);
}

/** Keys of the command, right-aligned in the row: `<CommandShortcut>⌘P</CommandShortcut>`. */
function CommandShortcut({className, children, ...props}: CommandShortcutProps) {
	// A key combination reads left to right (⌘P) also inside a right-to-left row: the text sits in its own isolate.
	return (
		<span data-slot="command-shortcut" className={cn(styles.shortcut, className)} {...props}>
			<bdi dir="ltr">{children}</bdi>
		</span>
	);
}

export {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
};
