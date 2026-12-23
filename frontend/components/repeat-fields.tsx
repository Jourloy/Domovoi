"use client";

import {useId} from "react";
import {DatePickerInput, parsePickerDate, toIsoDate} from "@jourloy/00/ui/date-picker";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {missesMonths, weekdayNames, type RepeatUnit, type Schedule} from "@/lib/recurrences";
import {parseTypedDate} from "./pickers";
import styles from "./recurrences.module.css";

const everyNames: Record<RepeatUnit, string> = {
	day: "Interval in days",
	week: "Interval in weeks",
	month: "Interval in months",
};

/** How often a recurring issue comes and from which day; the unit is chosen among the properties of the issue. */
export function RepeatFields({value, onChange}: {value: Schedule; onChange: (schedule: Schedule) => void}) {
	const id = useId();
	return (
		<fieldset className={styles.repeat}>
			<legend className={styles.legend}>Schedule</legend>
			<div className={styles.pair}>
				<Field>
					<FieldLabel htmlFor={`${id}-every`}>{everyNames[value.unit]}</FieldLabel>
					<Input
						id={`${id}-every`}
						type="number"
						min={1}
						max={99}
						step={1}
						value={value.every || ""}
						onChange={event => onChange({...value, every: Number(event.target.value)})}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-start`}>Starting on</FieldLabel>
					<DatePickerInput
						locale={{code: "en-US"}}
						formatDate={toIsoDate}
						parseDate={parseTypedDate}
						placeholder="YYYY-MM-DD"
						buttonLabel="Choose a date"
						popupLabel="Choose a date"
						id={`${id}-start`}
						value={parsePickerDate(value.startsOn)}
						aria-invalid={!value.startsOn || undefined}
						onValueChange={day => onChange({...value, startsOn: day ? toIsoDate(day) : ""})}
						onInvalidText={() => onChange({...value, startsOn: ""})}
					/>
					{value.startsOn ? null : <FieldError>Enter the date as YYYY-MM-DD.</FieldError>}
				</Field>
			</div>
			{value.unit === "week" ? (
				<ToggleGroup
					multiple
					aria-label="Days of the week"
					variant="outline"
					size="sm"
					className={styles.weekdays}
					value={value.weekdays.map(String)}
					onValueChange={days => onChange({...value, weekdays: days.map(Number).sort()})}
				>
					{weekdayNames.map((day, index) => (
						<ToggleGroupItem key={day.name} value={String(index + 1)} aria-label={day.name}>
							{day.short}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			) : null}
			<p className={styles.hint}>
				{value.unit === "month" ? "The day of the month comes from the start date. " : null}
				{missesMonths(value) ? "If a month has no such day, the issue appears on its last day. " : null}
				A new issue appears at the start of the day (time zone {value.timeZone}). While the previous one is open, no new one is created.
			</p>
		</fieldset>
	);
}
