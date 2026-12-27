"use client";
import {useEffect, useRef, type ChangeEvent, type ComponentProps, type Ref} from "react";
import {
	DayPicker,
	formatCaption,
	getDefaultClassNames,
	useDayPicker,
	type DayButton,
	type DropdownProps,
	type Locale,
} from "react-day-picker";
import {ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon} from "lucide-react";
import {cn} from "../../utils";
import {Button, buttonVariants, type ButtonVariant} from "../button";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "../select";
import styles from "./calendar.module.css";
import {calendarLocale} from "../../locale";

/** shadcn's props: everything `DayPicker` takes (the three selection modes included) plus `buttonVariant` for the month arrows. */
export type CalendarProps = ComponentProps<typeof DayPicker> & {
	/** Variant of the previous and next month buttons (`ghost` by default). */
	buttonVariant?: ButtonVariant | null;
};
export type CalendarDayButtonProps = ComponentProps<typeof DayButton> & {
	/** Locale for the `data-day` attribute. Inside `Calendar` it defaults to the calendar's locale. */
	locale?: Partial<Locale>;
};

/** "октябрь 2026" is a heading of the grid: Russian month names are written in lower case, the caption starts with a capital. */
function capitalize(text: string, locale?: string) {
	return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/*
 * The replacement components are declared once, at module level. shadcn declares them inline in `components={{...}}`,
 * which gives React a new component type on every render and remounts the whole month grid after each selection.
 */
function CalendarRoot({className, rootRef, ...props}: ComponentProps<"div"> & {rootRef?: Ref<HTMLDivElement>}) {
	return <div data-slot="calendar" ref={rootRef} className={cn(className)} {...props} />;
}

function CalendarChevron({
	className,
	orientation,
}: {
	className?: string;
	orientation?: "up" | "down" | "left" | "right";
	// RDP also passes `size`, `disabled` and `style`: the icon sizes come from the 16 / 20 / 24 scale instead.
	[key: string]: unknown;
}) {
	if (orientation === "left") {
		return <ChevronLeftIcon size={20} strokeWidth={1.5} aria-hidden="true" className={className} />;
	}
	if (orientation === "right") {
		return <ChevronRightIcon size={20} strokeWidth={1.5} aria-hidden="true" className={className} />;
	}
	return <ChevronDownIcon size={16} strokeWidth={1.5} aria-hidden="true" className={className} />;
}

/** The month and the year are chosen from the list of 00, not from the browser's own one (00.md section 10.3). */
function CalendarDropdown({options = [], value, onChange, disabled, className, style, "aria-label": label}: DropdownProps) {
	return (
		<Select
			items={options}
			value={Number(value)}
			disabled={disabled}
			// DayPicker waits for the event of a native select and reads only its value.
			onValueChange={next => onChange?.({target: {value: String(next)}} as ChangeEvent<HTMLSelectElement>)}
		>
			<SelectTrigger size="sm" aria-label={label} className={cn(styles.dropdown, className)} style={style}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent alignItemWithTrigger={false} className={styles.dropdownList}>
				{options.map(option => (
					<SelectItem key={option.value} value={option.value} disabled={option.disabled}>
						{option.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function CalendarWeekNumber({
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	week,
	children,
	...props
}: ComponentProps<"th"> & {week?: unknown}) {
	return (
		<th {...props}>
			<div className={styles.weekNumberCell}>{children}</div>
		</th>
	);
}

function Calendar({
	className,
	classNames,
	showOutsideDays = true,
	captionLayout = "label",
	buttonVariant = "ghost",
	locale = calendarLocale(),
	formatters,
	components,
	...props
}: CalendarProps) {
	const defaultClassNames = getDefaultClassNames();
	const navButton = cn(buttonVariants({variant: buttonVariant, size: "icon"}), styles.navButton);

	return (
		<DayPicker
			showOutsideDays={showOutsideDays}
			className={cn(styles.root, className)}
			captionLayout={captionLayout}
			locale={locale}
			formatters={{
				formatCaption: (month, options, dateLib) =>
					capitalize(formatCaption(month, options, dateLib), locale?.code),
				formatMonthDropdown: date =>
					capitalize(date.toLocaleString(locale?.code, {month: "long"}), locale?.code),
				...formatters,
			}}
			classNames={{
				root: defaultClassNames.root,
				months: cn(styles.months, defaultClassNames.months),
				month: cn(styles.month, defaultClassNames.month),
				nav: cn(styles.nav, defaultClassNames.nav),
				button_previous: cn(navButton, defaultClassNames.button_previous),
				button_next: cn(navButton, defaultClassNames.button_next),
				month_caption: cn(styles.monthCaption, defaultClassNames.month_caption),
				dropdowns: cn(styles.dropdowns, defaultClassNames.dropdowns),
				caption_label: cn(styles.captionLabel, defaultClassNames.caption_label),
				month_grid: cn(styles.monthGrid, defaultClassNames.month_grid),
				weekdays: cn(styles.weekdays, defaultClassNames.weekdays),
				weekday: cn(styles.weekday, defaultClassNames.weekday),
				week: cn(styles.week, defaultClassNames.week),
				week_number_header: cn(styles.weekNumberHeader, defaultClassNames.week_number_header),
				week_number: cn(styles.weekNumber, defaultClassNames.week_number),
				day: cn(styles.day, defaultClassNames.day),
				range_start: cn(styles.rangeStart, defaultClassNames.range_start),
				range_middle: cn(styles.rangeMiddle, defaultClassNames.range_middle),
				range_end: cn(styles.rangeEnd, defaultClassNames.range_end),
				today: cn(styles.today, defaultClassNames.today),
				outside: cn(styles.outside, defaultClassNames.outside),
				disabled: cn(styles.disabled, defaultClassNames.disabled),
				hidden: cn(styles.hidden, defaultClassNames.hidden),
				...classNames,
			}}
			components={{
				Root: CalendarRoot,
				Chevron: CalendarChevron,
				DayButton: CalendarDayButton,
				Dropdown: CalendarDropdown,
				WeekNumber: CalendarWeekNumber,
				...components,
			}}
			{...props}
		/>
	);
}

function CalendarDayButton({className, day, modifiers, locale, ...props}: CalendarDayButtonProps) {
	const ref = useRef<HTMLButtonElement>(null);
	// The day button only exists inside a DayPicker, so its context is always there. Reading the locale from it keeps `data-day`
	// the same on the server and in the browser also for a custom `components.DayButton` that wraps this one and passes no `locale`.
	const {dayPickerProps} = useDayPicker();
	const dayLocale = locale ?? dayPickerProps.locale;
	// DayPicker moves the roving focus by setting `modifiers.focused`; the button takes the real focus here.
	useEffect(() => {
		if (modifiers.focused) ref.current?.focus();
	}, [modifiers.focused]);

	return (
		<Button
			ref={ref}
			variant="ghost"
			size="icon"
			data-day={day.date.toLocaleDateString(dayLocale?.code)}
			data-selected-single={
				modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle
			}
			data-range-start={modifiers.range_start}
			data-range-end={modifiers.range_end}
			data-range-middle={modifiers.range_middle}
			className={cn(styles.dayButton, className)}
			{...props}
		/>
	);
}

export {Calendar, CalendarDayButton};
