/*
 * No "use client" here on purpose: this entry only re-exports. The components live in `./calendar`, which carries the
 * directive because they use hooks and DayPicker's context.
 */
export {Calendar, CalendarDayButton} from "./calendar";
export type {CalendarDayButtonProps, CalendarProps} from "./calendar";
