import type {ReactNode, SVGProps} from "react";

/** Sizes of UI icons in Atmosphere. The stroke is always 1.5px, whatever the size. */
export type UiIconSize = 16 | 20 | 24;
export type UiIconProps = Omit<SVGProps<SVGSVGElement>, "width" | "height" | "viewBox" | "children"> & {
	size?: UiIconSize;
};

/**
 * Shared frame for inline UI icons: currentColor, 1.5px round stroke, 16/20/24 px.
 * Geometry is drawn on a 20 grid; `non-scaling-stroke` keeps the line 1.5px at 16 and 24 too.
 */
function UiIcon({size = 20, children, ...props}: UiIconProps & {children: ReactNode}) {
	return (
		<svg
			aria-hidden="true"
			focusable="false"
			{...props}
			width={size}
			height={size}
			viewBox="0 0 20 20"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{children}
		</svg>
	);
}

export function ArrowRightIcon(props: UiIconProps) {
	return (
		<UiIcon {...props}>
			<path d="M3 10h14m-6-6 6 6-6 6" vectorEffect="non-scaling-stroke" />
		</UiIcon>
	);
}

export function CloseIcon(props: UiIconProps) {
	return (
		<UiIcon {...props}>
			<path d="m5 5 10 10M15 5 5 15" vectorEffect="non-scaling-stroke" />
		</UiIcon>
	);
}

export function ChevronDownIcon(props: UiIconProps) {
	return (
		<UiIcon {...props}>
			<path d="m5 7 5 5 5-5" vectorEffect="non-scaling-stroke" />
		</UiIcon>
	);
}

export function CheckIcon(props: UiIconProps) {
	return (
		<UiIcon {...props}>
			<path d="m4.5 10.5 3.5 3.5 7.5-8" vectorEffect="non-scaling-stroke" />
		</UiIcon>
	);
}

export function AlertIcon(props: UiIconProps) {
	return (
		<UiIcon {...props}>
			<path d="M10 5.5v5.5M10 14.5h.01" vectorEffect="non-scaling-stroke" />
		</UiIcon>
	);
}
