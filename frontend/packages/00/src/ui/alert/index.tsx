/*
 * No "use client" here on purpose: the parts are plain markup, so a Server Component can render the whole alert.
 */
export {Alert, AlertTitle, AlertDescription, AlertAction} from "./alert";
export type {
	AlertProps,
	AlertTitleProps,
	AlertDescriptionProps,
	AlertActionProps,
	AlertVariant,
	AlertVariantProps,
} from "./alert";
