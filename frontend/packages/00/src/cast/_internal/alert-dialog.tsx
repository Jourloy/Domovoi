"use client";

import type {ComponentProps} from "react";
import {AtmosphereCast} from "../../components/AtmosphereCast";
import {
	AlertDialogAction as PlainAction,
	AlertDialogCancel as PlainCancel,
	AlertDialogContent as Plain,
	type AlertDialogContentProps,
} from "../../ui/alert-dialog";
import {OnFoil} from "./button";
import {buttonCast} from "./button-cast";
import styles from "../cast.module.css";

/** Like the content of a dialog: figures of its own in a square window. */
export function AlertDialogContent({children, ...props}: Omit<AlertDialogContentProps, "className">) {
	return (
		<Plain className={styles.layer} {...props}>
			<OnFoil value={false}>
				<AtmosphereCast className={styles.dialog}>{children}</AtmosphereCast>
			</OnFoil>
		</Plain>
	);
}

export function AlertDialogAction(props: ComponentProps<typeof PlainAction>) {
	return <PlainAction {...buttonCast({variant: props.variant})} {...props} />;
}

export function AlertDialogCancel(props: ComponentProps<typeof PlainCancel>) {
	return <PlainCancel {...buttonCast({variant: "outline"})} {...props} />;
}
