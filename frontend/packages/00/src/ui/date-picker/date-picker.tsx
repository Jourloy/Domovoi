"use client";
import {
	useCallback,
	useRef,
	useState,
	type AriaAttributes,
	type ComponentProps,
	type FocusEvent,
	type KeyboardEvent,
	type ReactNode,
} from "react";
import {CalendarIcon} from "lucide-react";
import type {DateRange, Locale} from "react-day-picker";
import {cn} from "../../utils";
import {Button, type ButtonVariant} from "../button";
import {Calendar, type CalendarProps} from "../calendar";
import {InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput} from "../input-group";
import {Popover, PopoverContent, PopoverTrigger} from "../popover";
import {
	formatPickerDate,
	formatPickerNumericDate,
	formatPickerRange,
	parsePickerDate,
	toIsoDate,
} from "./format";
import styles from "./date-picker.module.css";
import {calendarLocale, uiText} from "../../locale";

/*
 * "use client": the pickers keep the date, the open state and the typed text. Every part is exported from this one
 * module; `index.tsx` only re-exports. The shadcn recipe (Popover + Calendar + Button) is wrapped into three components.
 */

export type {DateRange};

/** The `Calendar` props a picker lets through. The selection (`mode`, `selected`, `onSelect`) and the month while navigating are the picker's; `defaultMonth` is the month of an empty picker. */
export type DatePickerCalendarProps = Pick<
	CalendarProps,
	| "captionLayout"
	| "disabled"
	| "hidden"
	| "startMonth"
	| "endMonth"
	| "fixedWeeks"
	| "showOutsideDays"
	| "showWeekNumber"
	| "weekStartsOn"
	| "timeZone"
	| "today"
	| "defaultMonth"
	| "modifiers"
	| "modifiersClassNames"
	| "numberOfMonths"
	| "labels"
	| "formatters"
	| "components"
	| "classNames"
	| "buttonVariant"
	| "pagedNavigation"
	| "dir"
>;

type PickerAria = Pick<
	AriaAttributes,
	"aria-invalid" | "aria-label" | "aria-labelledby" | "aria-describedby"
>;

type PickerShared = PickerAria & {
	/** Id of the trigger button, for `<Label htmlFor>`. */
	id?: string;
	disabled?: boolean;
	/**
	 * Marks the trigger `data-required` for styling. ARIA has no «required» for a button (`aria-required` is not allowed on
	 * `role="button"`), so the mark «обязательное поле» is the form's text, as the library contract asks.
	 */
	required?: boolean;
	/** Calendar and number format locale (the current language by default). */
	locale?: Partial<Locale>;
	/** `Button` variant of the trigger. Default `outline`. */
	variant?: ButtonVariant | null;
	/** Alignment of the layer to the trigger. Default `start`. */
	align?: "start" | "center" | "end";
	open?: boolean;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Accessible name of the calendar layer. */
	popupLabel?: string;
	/** Class of the layer (`PopoverContent`). */
	contentClassName?: string;
	/** Class of the trigger. */
	className?: string;
	/** Further `Calendar` props: `captionLayout`, `disabled` days, `startMonth`, `endMonth`, `numberOfMonths`. */
	calendarProps?: DatePickerCalendarProps;
};

export type DatePickerPreset = {label: string; value: Date};
export type DateRangePickerPreset = {label: string; value: DateRange};

export type DatePickerProps = PickerShared & {
	/** The chosen day. Passing the prop (even `undefined`) makes the picker controlled. */
	value?: Date | null;
	defaultValue?: Date | null;
	onValueChange?: (date: Date | undefined) => void;
	/** Text of the empty trigger. Default «Выберите дату». */
	placeholder?: string;
	/** How the chosen day is written on the trigger. Default «12 октября 2026». */
	formatDate?: (date: Date) => string;
	/** Closes the layer after a day is chosen. Default `true`. */
	closeOnSelect?: boolean;
	/** Ready choices (a row of buttons above the calendar). */
	presets?: DatePickerPreset[];
	/** Accessible name of the row of ready choices. Default «Готовые даты». */
	presetsLabel?: string;
	/** Name of a hidden field that carries the day as `2026-10-12` in a form. */
	name?: string;
};

export type DateRangePickerProps = PickerShared & {
	value?: DateRange | null;
	defaultValue?: DateRange | null;
	onValueChange?: (range: DateRange | undefined) => void;
	/** Text of the empty trigger. Default «Выберите период». */
	placeholder?: string;
	/** How the range is written on the trigger. Default «12–18 окт. 2026». */
	formatRange?: (range: DateRange) => string;
	/** Closes the layer once both ends are chosen. Default `false`: the range is usually adjusted. */
	closeOnSelect?: boolean;
	presets?: DateRangePickerPreset[];
	/** Accessible name of the row of ready choices. Default «Готовые периоды». */
	presetsLabel?: string;
	/** Number of months shown. Default 2 (the calendar stacks them on a narrow screen); `calendarProps.numberOfMonths` is read when this one is not set. */
	numberOfMonths?: number;
	/** Names of hidden fields that carry the start and the end as `2026-10-12`. */
	nameFrom?: string;
	nameTo?: string;
};

export type DatePickerInputProps = PickerAria &
	Pick<
		ComponentProps<typeof InputGroupInput>,
		"id" | "disabled" | "readOnly" | "required" | "placeholder" | "autoFocus" | "onFocus"
	> & {
		value?: Date | null;
		defaultValue?: Date | null;
		onValueChange?: (date: Date | undefined) => void;
		/** How a day is written in the field. Default `12.10.2026`. */
		formatDate?: (date: Date) => string;
		/** Reads the typed text. Default: `12.10.2026`, `12/10/2026`, `2026-10-12`, `12 октября 2026`. */
		parseDate?: (text: string) => Date | undefined;
		/** Called on blur or Enter when the text is not a date. */
		onInvalidText?: (text: string) => void;
		locale?: Partial<Locale>;
		/** Accessible name of the calendar button. Default «Выбрать дату». */
		buttonLabel?: string;
		popupLabel?: string;
		align?: "start" | "center" | "end";
		open?: boolean;
		defaultOpen?: boolean;
		onOpenChange?: (open: boolean) => void;
		contentClassName?: string;
		/** Class of the frame (the group) around the field. */
		className?: string;
		calendarProps?: DatePickerCalendarProps;
		/** Name of a hidden field that carries the day as `2026-10-12` in a form. */
		name?: string;
	};

/**
 * Value held by the parent when `controlled`, by the picker otherwise. For the day or the period `controlled` is
 * `"value" in props`, which tells «controlled and empty» from «not controlled»: `value={undefined}` is a real, empty
 * value. For `open` it is `open !== undefined`, the usual React and Base UI rule.
 */
function useControllable<T>(
	controlled: boolean,
	value: T,
	defaultValue: T,
	onChange?: (next: T) => void
) {
	const [inner, setInner] = useState<T>(defaultValue);
	const current = controlled ? value : inner;
	const change = useCallback(
		(next: T) => {
			if (!controlled) setInner(next);
			onChange?.(next);
		},
		[controlled, onChange]
	);
	return [current, change] as const;
}

/** An Invalid Date (`new Date("x")`, a failed custom `parseDate`) is «no day»: `Intl` would throw on it and the field would crash. */
function validDay(value: Date | null | undefined) {
	return value && !Number.isNaN(value.getTime()) ? value : undefined;
}

function toDate(value: Date | null | undefined) {
	return validDay(value);
}

function toRange(value: DateRange | null | undefined) {
	const from = validDay(value?.from);
	return from ? {from, to: validDay(value?.to)} : undefined;
}

/**
 * Where the focus lands when the layer opens: the day a keyboard user means (the chosen day, else today, else the first
 * one; react-day-picker keeps exactly that button in the tab order), not the «previous month» arrow, as in the ARIA date
 * picker dialog pattern. A touch opening keeps Base UI's default, which focuses the layer itself.
 */
function useDayFocus() {
	const popupRef = useRef<HTMLDivElement | null>(null);
	const initialFocus = useCallback(
		(openType: string) =>
			openType === "touch"
				? true
				: (popupRef.current?.querySelector<HTMLElement>("button[data-day][tabindex='0']") ??
					true),
		[]
	);
	return {popupRef, initialFocus};
}

/** A row of buttons above the calendar: «Сегодня», «Через неделю»… Each applies its value and, for a single day, may close the layer. */
function PresetRow<T>({
	presets,
	onChoose,
	label,
}: {
	presets: {label: string; value: T}[];
	onChoose: (value: T) => void;
	label: string;
}) {
	return (
		<div role="group" aria-label={label} className={styles.presets} data-slot="date-picker-presets">
			{presets.map(preset => (
				<Button
					key={preset.label}
					type="button"
					variant="outline"
					size="sm"
					onClick={() => onChoose(preset.value)}
				>
					{preset.label}
				</Button>
			))}
		</div>
	);
}

type TriggerProps = {
	id?: string;
	disabled?: boolean;
	required?: boolean;
	variant?: ButtonVariant | null;
	className?: string;
	empty: boolean;
	children: ReactNode;
} & PickerAria;

/** The shared trigger: an outline `Button` with a calendar icon and the text on one line. */
function PickerTrigger({
	id,
	disabled,
	required,
	variant = "outline",
	className,
	empty,
	children,
	...aria
}: TriggerProps) {
	return (
		<PopoverTrigger
			data-slot="date-picker-trigger"
			id={id}
			disabled={disabled}
			data-required={required || undefined}
			{...aria}
			render={
				<Button variant={variant} data-empty={empty} className={cn(styles.trigger, className)} />
			}
		>
			<CalendarIcon data-icon="inline-start" strokeWidth={1.5} aria-hidden="true" />
			<span className={styles.label}>{children}</span>
		</PopoverTrigger>
	);
}

function SinglePanel({
	date,
	onChoose,
	presets,
	presetsLabel,
	locale,
	calendarProps,
}: {
	date: Date | undefined;
	onChoose: (date: Date | undefined) => void;
	presets: DatePickerPreset[] | undefined;
	presetsLabel: string;
	locale: Partial<Locale>;
	calendarProps: DatePickerCalendarProps | undefined;
}) {
	// The layer mounts when it opens, so the calendar starts on the chosen day's month and follows presets afterwards.
	const [month, setMonth] = useState<Date | undefined>(date);
	return (
		<>
			{presets && presets.length > 0 ? (
				<PresetRow
					label={presetsLabel}
					presets={presets}
					onChoose={value => {
						setMonth(value);
						onChoose(value);
					}}
				/>
			) : null}
			<Calendar
				{...calendarProps}
				mode="single"
				locale={locale}
				selected={date}
				onSelect={onChoose}
				month={month}
				onMonthChange={setMonth}
			/>
		</>
	);
}

/**
 * One day: an outline button with the day (or the placeholder) that opens a calendar. The shadcn recipe «Popover +
 * Calendar + Button» in one component, with Russian formatting, a controlled or uncontrolled value and a hidden
 * form field.
 */
function DatePicker(props: DatePickerProps) {
	const {
		value,
		defaultValue,
		onValueChange,
		placeholder = uiText("Выберите дату"),
		formatDate,
		closeOnSelect = true,
		presets,
		presetsLabel = uiText("Готовые даты"),
		name,
		id,
		disabled,
		required,
		locale = calendarLocale(),
		variant,
		align = "start",
		open: openProp,
		defaultOpen = false,
		onOpenChange,
		popupLabel = uiText("Выбор даты"),
		contentClassName,
		className,
		calendarProps,
		...aria
	} = props;
	const [date, setDate] = useControllable<Date | null | undefined>(
		"value" in props,
		value,
		defaultValue,
		next => onValueChange?.(toDate(next))
	);
	const [open, setOpen] = useControllable<boolean>(
		openProp !== undefined,
		openProp ?? false,
		defaultOpen,
		onOpenChange
	);
	const chosen = toDate(date);
	const {popupRef, initialFocus} = useDayFocus();

	function choose(next: Date | undefined) {
		setDate(next ?? null);
		if (closeOnSelect && next) setOpen(false);
	}

	return (
		<>
			<Popover open={open} onOpenChange={setOpen}>
				<PickerTrigger
					id={id}
					disabled={disabled}
					required={required}
					variant={variant}
					className={className}
					empty={!chosen}
					{...aria}
				>
					{chosen
						? (formatDate ?? ((day: Date) => formatPickerDate(day, locale)))(chosen)
						: placeholder}
				</PickerTrigger>
				<PopoverContent
					ref={popupRef}
					align={align}
					aria-label={popupLabel}
					initialFocus={initialFocus}
					className={cn(styles.content, contentClassName)}
					data-slot="date-picker-content"
				>
					<SinglePanel
						date={chosen}
						onChoose={choose}
						presets={presets}
						presetsLabel={presetsLabel}
						locale={locale}
						calendarProps={calendarProps}
					/>
				</PopoverContent>
			</Popover>
			{name ? <input type="hidden" name={name} value={chosen ? toIsoDate(chosen) : ""} /> : null}
		</>
	);
}

function RangePanel({
	range,
	onChoose,
	presets,
	presetsLabel,
	locale,
	numberOfMonths,
	calendarProps,
}: {
	range: DateRange | undefined;
	onChoose: (range: DateRange | undefined) => void;
	presets: DateRangePickerPreset[] | undefined;
	presetsLabel: string;
	locale: Partial<Locale>;
	numberOfMonths: number;
	calendarProps: DatePickerCalendarProps | undefined;
}) {
	const [month, setMonth] = useState<Date | undefined>(range?.from);
	return (
		<>
			{presets && presets.length > 0 ? (
				<PresetRow
					label={presetsLabel}
					presets={presets}
					onChoose={value => {
						setMonth(value.from);
						onChoose(value);
					}}
				/>
			) : null}
			<Calendar
				{...calendarProps}
				mode="range"
				locale={locale}
				numberOfMonths={numberOfMonths}
				selected={range}
				onSelect={onChoose}
				month={month}
				onMonthChange={setMonth}
			/>
		</>
	);
}

/** A period: the trigger shows «12–18 окт. 2026», the layer holds a calendar of two months (one under 768 px). */
function DateRangePicker(props: DateRangePickerProps) {
	const {
		value,
		defaultValue,
		onValueChange,
		placeholder = uiText("Выберите период"),
		formatRange,
		closeOnSelect = false,
		presets,
		presetsLabel = uiText("Готовые периоды"),
		numberOfMonths: numberOfMonthsProp,
		nameFrom,
		nameTo,
		id,
		disabled,
		required,
		locale = calendarLocale(),
		variant,
		align = "start",
		open: openProp,
		defaultOpen = false,
		onOpenChange,
		popupLabel = uiText("Выбор периода"),
		contentClassName,
		className,
		calendarProps,
		...aria
	} = props;
	const [range, setRange] = useControllable<DateRange | null | undefined>(
		"value" in props,
		value,
		defaultValue,
		next => onValueChange?.(next ?? undefined)
	);
	const [open, setOpen] = useControllable<boolean>(
		openProp !== undefined,
		openProp ?? false,
		defaultOpen,
		onOpenChange
	);
	const chosen = toRange(range);
	const {popupRef, initialFocus} = useDayFocus();
	// The prop wins, then the same field of `calendarProps` (where one looks for it), then two months.
	const numberOfMonths = numberOfMonthsProp ?? calendarProps?.numberOfMonths ?? 2;

	function choose(next: DateRange | undefined) {
		setRange(next ?? null);
		if (closeOnSelect && next?.from && next.to) setOpen(false);
	}

	const text = chosen?.from
		? chosen.to && formatRange
			? formatRange(chosen)
			: formatPickerRange(chosen, locale)
		: placeholder;

	return (
		<>
			<Popover open={open} onOpenChange={setOpen}>
				<PickerTrigger
					id={id}
					disabled={disabled}
					required={required}
					variant={variant}
					className={className}
					empty={!chosen?.from}
					{...aria}
				>
					{text}
				</PickerTrigger>
				<PopoverContent
					ref={popupRef}
					align={align}
					aria-label={popupLabel}
					initialFocus={initialFocus}
					className={cn(styles.content, contentClassName)}
					data-slot="date-picker-content"
				>
					<RangePanel
						range={chosen}
						onChoose={choose}
						presets={presets}
						presetsLabel={presetsLabel}
						locale={locale}
						numberOfMonths={numberOfMonths}
						calendarProps={calendarProps}
					/>
				</PopoverContent>
			</Popover>
			{nameFrom ? (
				<input
					type="hidden"
					name={nameFrom}
					value={chosen?.from ? toIsoDate(chosen.from) : ""}
				/>
			) : null}
			{nameTo ? (
				<input type="hidden" name={nameTo} value={chosen?.to ? toIsoDate(chosen.to) : ""} />
			) : null}
		</>
	);
}

/**
 * A field with a typed date and a calendar button (the shadcn «Input» recipe). The text is read while it is typed
 * (a complete date updates the value at once), normalized on blur and on Enter, and ArrowDown opens the calendar.
 * Text that is not a date marks the field `aria-invalid` and calls `onInvalidText`; the message is the form's.
 */
function DatePickerInput(props: DatePickerInputProps) {
	const {
		value,
		defaultValue,
		onValueChange,
		formatDate,
		parseDate,
		onInvalidText,
		locale = calendarLocale(),
		buttonLabel = uiText("Выбрать дату"),
		popupLabel = uiText("Выбор даты"),
		align = "end",
		open: openProp,
		defaultOpen = false,
		onOpenChange,
		contentClassName,
		className,
		calendarProps,
		name,
		placeholder = uiText("дд.мм.гггг"),
		onFocus,
		"aria-invalid": ariaInvalid,
		...rest
	} = props;
	const format = useCallback(
		(day: Date) => (formatDate ?? ((d: Date) => formatPickerNumericDate(d, locale)))(day),
		[formatDate, locale]
	);
	const read = useCallback(
		(text: string, allowShortYear: boolean) =>
			validDay(parseDate ? parseDate(text) : parsePickerDate(text, {allowShortYear})),
		[parseDate]
	);
	const [date, setDate] = useControllable<Date | null | undefined>(
		"value" in props,
		value,
		defaultValue,
		next => onValueChange?.(toDate(next))
	);
	const [open, setOpen] = useControllable<boolean>(
		openProp !== undefined,
		openProp ?? false,
		defaultOpen,
		onOpenChange
	);
	const chosen = toDate(date);
	const {popupRef, initialFocus} = useDayFocus();
	const [text, setText] = useState(() => (chosen ? format(chosen) : ""));
	// The text follows the value when the value changes from outside (a calendar pick, a controlled reset), but not
	// while the user types: a typed date has already set the value, so its time is remembered here and matches.
	const [seen, setSeen] = useState<number | undefined>(chosen?.getTime());
	const [invalid, setInvalid] = useState(false);
	if (!Object.is(chosen?.getTime(), seen)) {
		setSeen(chosen?.getTime());
		setText(chosen ? format(chosen) : "");
		setInvalid(false);
	}

	function handleChange(next: string) {
		setText(next);
		setInvalid(false);
		if (!next.trim()) {
			setSeen(undefined);
			setDate(null);
			return;
		}
		const parsed = read(next, false);
		if (parsed) {
			setSeen(parsed.getTime());
			setDate(parsed);
		}
	}

	function commit() {
		if (!text.trim()) return;
		const parsed = read(text, true);
		if (parsed) {
			setSeen(parsed.getTime());
			setDate(parsed);
			setText(format(parsed));
			setInvalid(false);
		} else {
			setInvalid(true);
			onInvalidText?.(text);
		}
	}

	function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === "ArrowDown" && !event.altKey) {
			event.preventDefault();
			setOpen(true);
		} else if (event.key === "Enter") {
			commit();
		}
	}

	function choose(next: Date | undefined) {
		if (!next) return;
		setSeen(next.getTime());
		setDate(next);
		setText(format(next));
		setInvalid(false);
		setOpen(false);
	}

	// The Popover wraps the whole group, and its layer is a sibling of the group, not a child of the addon: a click inside
	// a portaled layer still bubbles through the React tree, and the addon's own click handler (it focuses the field)
	// would pull the focus out of the layer on every click that is not on a button (the month list, the weekday row).
	return (
		<>
			<Popover open={open} onOpenChange={setOpen}>
				<InputGroup className={className}>
					<InputGroupInput
						type="text"
						autoComplete="off"
						placeholder={placeholder}
						value={text}
						aria-invalid={ariaInvalid ?? (invalid ? true : undefined)}
						onChange={event => handleChange(event.target.value)}
						onBlur={(event: FocusEvent<HTMLInputElement>) => {
							// Moving into the calendar layer is not leaving the field.
							if (
								event.relatedTarget instanceof Element &&
								event.relatedTarget.closest("[data-slot='date-picker-content']")
							)
								return;
							commit();
						}}
						onKeyDown={handleKeyDown}
						onFocus={onFocus}
						{...rest}
					/>
					<InputGroupAddon align="inline-end">
						<PopoverTrigger
							data-slot="date-picker-trigger"
							aria-label={buttonLabel}
							disabled={rest.disabled || rest.readOnly}
							render={<InputGroupButton variant="ghost" size="icon-xs" />}
						>
							<CalendarIcon strokeWidth={1.5} aria-hidden="true" />
						</PopoverTrigger>
					</InputGroupAddon>
				</InputGroup>
				<PopoverContent
					ref={popupRef}
					align={align}
					alignOffset={-8}
					sideOffset={10}
					aria-label={popupLabel}
					initialFocus={initialFocus}
					className={cn(styles.content, contentClassName)}
					data-slot="date-picker-content"
				>
					<Calendar
						{...calendarProps}
						mode="single"
						locale={locale}
						selected={chosen}
						onSelect={choose}
						defaultMonth={chosen ?? calendarProps?.defaultMonth}
					/>
				</PopoverContent>
			</Popover>
			{name ? <input type="hidden" name={name} value={chosen ? toIsoDate(chosen) : ""} /> : null}
		</>
	);
}

export {DatePicker, DatePickerInput, DateRangePicker};
