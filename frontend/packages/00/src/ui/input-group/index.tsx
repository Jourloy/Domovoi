/*
 * No "use client" here on purpose: this module only re-exports. The parts live in `./input-group` (which carries the
 * directive: `InputGroupAddon` has a click handler), so the entry itself stays importable from Server Components.
 */
export {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupText,
	InputGroupInput,
	InputGroupTextarea,
} from "./input-group";
export type {
	InputGroupProps,
	InputGroupAddonAlign,
	InputGroupAddonProps,
	InputGroupButtonSize,
	InputGroupButtonProps,
	InputGroupTextProps,
	InputGroupInputProps,
	InputGroupTextareaProps,
} from "./input-group";
