/*
 * No "use client": the icon of lucide-react is a client module itself, the wrapper only adds the role, the name and a class.
 */
import type {ComponentProps} from "react";
import {LoaderCircleIcon} from "lucide-react";
import {cn} from "../../utils";
import styles from "./spinner.module.css";
import {uiText} from "../../locale";

/** 16, 20 and 24 px, the sizes of UI icons (00.md section 9.3). */
export type SpinnerSize = 16 | 20 | 24;

export type SpinnerProps = Omit<ComponentProps<typeof LoaderCircleIcon>, "size"> & {
	/** Extension of shadcn, which sizes the spinner only through `className`. Default 16. */
	size?: SpinnerSize;
};

const sizeClass: Record<SpinnerSize, string | undefined> = {
	16: undefined,
	20: styles.size20,
	24: styles.size24,
};

/**
 * An indicator that something is loading: `role="status"` with the name "Загрузка". Next to a visible text ("Сохраняем...")
 * pass `aria-hidden="true"` so the same thing is not announced twice; for another action pass your own `aria-label`.
 * Inside a `Button` or a `Badge`, give it `data-icon="inline-start"` or `"inline-end"`.
 */
function Spinner({className, size = 16, ...props}: SpinnerProps) {
	return (
		<LoaderCircleIcon
			data-slot="spinner"
			role="status"
			aria-label={uiText("Загрузка")}
			strokeWidth={1.5}
			className={cn(styles.root, sizeClass[size], className)}
			{...props}
		/>
	);
}

export {Spinner};
