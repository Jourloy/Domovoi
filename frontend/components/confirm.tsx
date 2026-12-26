"use client";

import type {ReactElement, ReactNode} from "react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/components/cast/alert-dialog";
import {t} from "@/lib/language";

/** A destructive action behind a question that names its consequences (00.md §10.6). */
export function Confirm({
	trigger,
	title,
	description,
	action,
	onConfirm,
	open,
	onOpenChange,
}: {
	/** Without it the question is opened by `open`. */
	trigger?: ReactElement;
	title: string;
	description: ReactNode;
	action: string;
	onConfirm: () => void;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			{trigger ? <AlertDialogTrigger render={trigger} /> : null}
			<AlertDialogContent size="sm">
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						{action}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
