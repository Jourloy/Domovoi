/*
 * No "use client" here on purpose: the parts are plain markup, so a Server Component can render the whole card.
 */
export {
	Card,
	CardHeader,
	CardFooter,
	CardTitle,
	CardAction,
	CardDescription,
	CardContent,
} from "./card";
export type {
	CardProps,
	CardSize,
	CardHeaderProps,
	CardFooterProps,
	CardTitleProps,
	CardActionProps,
	CardDescriptionProps,
	CardContentProps,
} from "./card";
