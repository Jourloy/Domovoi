"use client";
import {
	useEffect,
	useId,
	useImperativeHandle,
	useRef,
	useState,
	type ComponentPropsWithRef,
} from "react";
import {cn} from "../../utils";
import {CheckIcon, ChevronDownIcon} from "../../ui-icons";
import base from "../../atmosphere-base.module.css";
import styles from "./field.module.css";
export type SelectOption = {value: string; label: string; disabled?: boolean};
type Props = ComponentPropsWithRef<"select"> & {options?: readonly SelectOption[]};

/** A select-only combobox enhanced over a real form control, including a no-JS fallback. */
export function SelectControl({
	options,
	children,
	className,
	id,
	ref: forwardedRef,
	onChange,
	onInvalid,
	...props
}: Props) {
	const generated = useId();
	const controlId = id ?? generated;
	const native = useRef<HTMLSelectElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const [enhanced, setEnhanced] = useState(false);
	const [items, setItems] = useState<SelectOption[]>([]);
	const [selected, setSelected] = useState("");
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);
	const [validation, setValidation] = useState("");
	const search = useRef({text: "", time: 0});
	useImperativeHandle(forwardedRef, () => native.current!);
	useEffect(() => {
		const element = native.current!;
		setItems(
			Array.from(element.options, option => ({
				value: option.value,
				label: option.label,
				disabled:
					option.disabled ||
					(option.parentElement instanceof HTMLOptGroupElement &&
						option.parentElement.disabled),
			}))
		);
		setSelected(element.value);
		setEnhanced(
			!props.multiple && !(props.size && props.size > 1) && "showPopover" in HTMLElement.prototype
		);
	}, [options, children, props.multiple, props.size, props.value]);
	useEffect(() => {
		const element = native.current!;
		let frame = 0;
		const reset = () => {
			frame = requestAnimationFrame(() => {
				setSelected(element.value);
				setValidation("");
				setOpen(false);
			});
		};
		element.form?.addEventListener("reset", reset);
		return () => {
			element.form?.removeEventListener("reset", reset);
			cancelAnimationFrame(frame);
		};
	}, []);
	const value = props.value !== undefined ? String(props.value) : selected;
	const enabled = items.map((item, i) => (item.disabled ? -1 : i)).filter(i => i >= 0);
	function close() {
		setOpen(false);
	}
	function choose(index: number) {
		const item = items[index];
		if (!item || item.disabled) return;
		const element = native.current!;
		element.value = item.value;
		element.dispatchEvent(new Event("change", {bubbles: true}));
		close();
		trigger.current?.focus();
	}
	function show() {
		if (props.disabled || !enabled.length) return;
		const index = items.findIndex(item => item.value === value && !item.disabled);
		setActive(index >= 0 ? index : enabled[0]!);
		setOpen(true);
	}
	useEffect(() => {
		const menu = list.current,
			button = trigger.current;
		if (!menu || !button || !open || props.disabled) return;
		const place = () => {
			const rect = button.getBoundingClientRect();
			const below = innerHeight - rect.bottom - 12,
				above = rect.top - 12;
			const upward = below < 200 && above > below;
			menu.style.width = `${Math.min(rect.width, innerWidth - 16)}px`;
			menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - rect.width - 8))}px`;
			menu.style.maxHeight = `${Math.max(80, Math.min(300, upward ? above : below))}px`;
			menu.style.top = upward ? "auto" : `${rect.bottom + 6}px`;
			menu.style.bottom = upward ? `${innerHeight - rect.top + 6}px` : "auto";
		};
		place();
		menu.showPopover();
		const outside = (e: PointerEvent) => {
			if (e.target instanceof Node && !menu.contains(e.target) && !button.contains(e.target))
				setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		window.addEventListener("resize", place);
		window.addEventListener("scroll", place, true);
		return () => {
			if (menu.matches(":popover-open")) menu.hidePopover();
			document.removeEventListener("pointerdown", outside);
			window.removeEventListener("resize", place);
			window.removeEventListener("scroll", place, true);
		};
	}, [open, props.disabled]);
	useEffect(() => {
		if (open)
			list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({block: "nearest"});
	}, [active, open]);
	return (
		<div className={styles.selectRoot}>
			<select
				{...props}
				ref={native}
				id={enhanced ? `${controlId}-native` : controlId}
				className={cn(
					base.base,
					enhanced ? styles.nativeSelect : styles.control,
					!enhanced && className
				)}
				tabIndex={enhanced ? -1 : props.tabIndex}
				aria-hidden={enhanced || undefined}
				onFocus={event => {
					props.onFocus?.(event);
					if (enhanced) trigger.current?.focus();
				}}
				onChange={event => {
					setSelected(event.target.value);
					setValidation("");
					onChange?.(event);
				}}
				onInvalid={event => {
					onInvalid?.(event);
					if (enhanced) {
						event.preventDefault();
						setValidation(event.currentTarget.validationMessage);
						trigger.current?.focus();
					}
				}}
			>
				{options
					? options.map(option => (
							<option key={option.value} value={option.value} disabled={option.disabled}>
								{option.label}
							</option>
						))
					: children}
			</select>
			{enhanced && (
				<>
					<button
						ref={trigger}
						id={controlId}
						type="button"
						role="combobox"
						aria-haspopup="listbox"
						aria-expanded={open && !props.disabled}
						aria-controls={`${controlId}-list`}
						aria-activedescendant={open ? `${controlId}-option-${active}` : undefined}
						aria-label={props["aria-label"]}
						aria-labelledby={props["aria-labelledby"]}
						aria-describedby={
							[props["aria-describedby"], validation && `${controlId}-validation`]
								.filter(Boolean)
								.join(" ") || undefined
						}
						aria-invalid={!!validation || props["aria-invalid"]}
						aria-required={props.required}
						disabled={props.disabled}
						tabIndex={props.tabIndex}
						className={cn(base.base, styles.control, styles.selectTrigger, className)}
						onClick={() => (open ? close() : show())}
						onBlur={() => close()}
						onKeyDown={event => {
							if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
								event.preventDefault();
								if (!open) {
									show();
									if (event.key === "Home") setActive(enabled[0] ?? 0);
									if (event.key === "End") setActive(enabled.at(-1) ?? 0);
									return;
								}
								const index = enabled.indexOf(active);
								setActive(
									event.key === "Home"
										? enabled[0]!
										: event.key === "End"
											? enabled.at(-1)!
											: (enabled[
													(index +
														(event.key === "ArrowDown" ? 1 : -1) +
														enabled.length) %
														enabled.length
												] ?? active)
								);
							} else if (event.key === "Enter" || event.key === " ") {
								event.preventDefault();
								if (open) choose(active);
								else show();
							} else if (event.key === "Escape" && open) {
								event.preventDefault();
								event.stopPropagation();
								close();
							} else if (event.key === "Tab") close();
							else if (
								event.key.length === 1 &&
								!event.ctrlKey &&
								!event.metaKey &&
								!event.altKey
							) {
								event.preventDefault();
								const now = performance.now();
								const next =
									now - search.current.time > 700
										? event.key
										: search.current.text + event.key;
								search.current = {text: next, time: now};
								const term = Array.from(next).every(c => c === next[0])
									? next[0]!
									: next;
								const start = enabled.indexOf(active);
								const order = [
									...enabled.slice(start + 1),
									...enabled.slice(0, start + 1),
								];
								const match = order.find(i =>
									items[i]!.label.toLocaleLowerCase().startsWith(
										term.toLocaleLowerCase()
									)
								);
								if (match !== undefined) {
									setActive(match);
									if (!open) {
										setOpen(true);
									}
								}
							}
						}}
					>
						<span>{items.find(item => item.value === value)?.label || "—"}</span>
						<ChevronDownIcon size={20} />
					</button>
					<div
						ref={list}
						id={`${controlId}-list`}
						popover="manual"
						role="listbox"
						aria-labelledby={controlId}
						className={cn(base.base, styles.selectList)}
					>
						{items.map((item, i) => (
							<div
								key={`${item.value}-${i}`}
								id={`${controlId}-option-${i}`}
								role="option"
								aria-selected={value === item.value}
								aria-disabled={item.disabled || undefined}
								data-index={i}
								data-active={active === i}
								className={styles.selectOption}
								onPointerDown={event => event.preventDefault()}
								onPointerMove={() => !item.disabled && setActive(i)}
								onClick={() => choose(i)}
							>
								<span>{item.label}</span>
								{value === item.value && (
									<span aria-hidden="true" className={styles.selectCheck}>
										<CheckIcon size={16} />
									</span>
								)}
							</div>
						))}
					</div>
					{validation && (
						<span id={`${controlId}-validation`} className={styles.error}>
							{validation}
						</span>
					)}
				</>
			)}
		</div>
	);
}
