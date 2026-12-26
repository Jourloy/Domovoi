"use client";
import {useEffect, useId, useRef, type ReactNode, type RefObject, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import {CloseIcon} from "../../ui-icons";
import {AtmosphereIconButton} from "../AtmosphereComposition";
import base from "../../atmosphere-base.module.css";
import styles from "./dialog.module.css";
import {uiText} from "../../locale";
export type AtmosphereDialogProps = Omit<
	HTMLAttributes<HTMLDialogElement>,
	"title" | "onClose" | "onCancel"
> & {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	closeLabel?: string;
	initialFocusRef?: RefObject<HTMLElement | null>;
	closeOnBackdrop?: boolean;
};
export function AtmosphereDialog({
	open,
	onOpenChange,
	title,
	description,
	actions,
	closeLabel = uiText("Закрыть"),
	initialFocusRef,
	closeOnBackdrop = true,
	className,
	children,
	...props
}: AtmosphereDialogProps) {
	const id = useId();
	const ref = useRef<HTMLDialogElement>(null);
	const opener = useRef<HTMLElement | null>(null);
	const latest = useRef({open, onOpenChange});
	useEffect(() => {
		latest.current = {open, onOpenChange};
	}, [open, onOpenChange]);
	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (open && !dialog.open) {
			opener.current =
				document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dialog.showModal();
			initialFocusRef?.current?.focus();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	}, [open, initialFocusRef]);
	useEffect(
		() => () => {
			if (opener.current?.isConnected) opener.current.focus({preventScroll: true});
		},
		[]
	);
	return (
		<dialog
			{...props}
			ref={ref}
			className={cn(base.base, styles.dialog, className)}
			aria-labelledby={`${id}-title`}
			aria-describedby={description ? `${id}-description` : undefined}
			onCancel={event => {
				event.preventDefault();
				onOpenChange(false);
			}}
			onClose={() => {
				if (opener.current?.isConnected) opener.current.focus({preventScroll: true});
				opener.current = null;
				if (latest.current.open) latest.current.onOpenChange(false);
			}}
			onKeyDown={event => {
				props.onKeyDown?.(event);
				if (event.defaultPrevented || event.key !== "Tab") return;
				// Keep Tab inside the modal even when the browser would move focus to its chrome.
				const controls = Array.from(
					event.currentTarget.querySelectorAll<HTMLElement>(
						"button, input, select, textarea, a[href], summary, [tabindex]"
					)
				).filter(
					el =>
						el.tabIndex >= 0 &&
						!el.matches(":disabled") &&
						el.getClientRects().length > 0 &&
						getComputedStyle(el).visibility !== "hidden"
				);
				const first = controls[0],
					last = controls[controls.length - 1];
				if (event.shiftKey && document.activeElement === first) {
					event.preventDefault();
					last?.focus();
				} else if (!event.shiftKey && document.activeElement === last) {
					event.preventDefault();
					first?.focus();
				}
			}}
			onClick={event => {
				props.onClick?.(event);
				if (event.defaultPrevented || !closeOnBackdrop || event.target !== event.currentTarget)
					return;
				const r = event.currentTarget.getBoundingClientRect();
				if (
					event.clientX < r.left ||
					event.clientX > r.right ||
					event.clientY < r.top ||
					event.clientY > r.bottom
				)
					onOpenChange(false);
			}}
		>
			<div className={styles.header}>
				<h2 id={`${id}-title`} className={styles.title}>
					{title}
				</h2>
				<AtmosphereIconButton label={closeLabel} onClick={() => onOpenChange(false)}>
					<CloseIcon size={20} />
				</AtmosphereIconButton>
			</div>
			{description && (
				<div id={`${id}-description`} className={styles.description}>
					{description}
				</div>
			)}
			<div className={styles.body}>{children}</div>
			{actions && <div className={styles.actions}>{actions}</div>}
		</dialog>
	);
}
export type AtmosphereBottomSheetProps = AtmosphereDialogProps;
export function AtmosphereBottomSheet({className, ...props}: AtmosphereBottomSheetProps) {
	return <AtmosphereDialog {...props} className={cn(styles.sheet, className)} />;
}
