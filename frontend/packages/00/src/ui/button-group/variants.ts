// No "use client" and no React: `buttonGroupVariants` is callable from Server Components.
import {cn} from "../../utils";
import styles from "./button-group.module.css";

export type ButtonGroupOrientation = "horizontal" | "vertical";

/** Same shape as shadcn's `VariantProps<typeof buttonGroupVariants>`: `null` means the default. */
export type ButtonGroupVariantProps = {
	orientation?: ButtonGroupOrientation | null;
};

const orientationClass: Record<ButtonGroupOrientation, string | undefined> = {
	horizontal: styles.horizontal,
	vertical: styles.vertical,
};

/** Class names of the group, for a container that must look like one but is not `<ButtonGroup>`. */
export function buttonGroupVariants({
	orientation,
	className,
}: ButtonGroupVariantProps & {className?: string} = {}) {
	return cn(styles.root, orientationClass[orientation ?? "horizontal"], className);
}
