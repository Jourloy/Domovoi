"use client";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type ReactNode,
} from "react";
import {cn} from "../../utils";
import {CloseIcon} from "../../ui-icons";
import {AtmosphereIconButton} from "../AtmosphereComposition";
import base from "../../atmosphere-base.module.css";
import styles from "./toast.module.css";
import {uiText} from "../../locale";
export type AtmosphereToastOptions = {
	title: string;
	description?: string;
	tone?: "success" | "info" | "error";
	duration?: number;
};
export type AtmosphereToastApi = {
	show: (options: AtmosphereToastOptions) => string;
	dismiss: (id: string) => void;
};
export type AtmosphereToastProviderProps = {
	children: ReactNode;
	duration?: number;
	max?: number;
	label?: string;
	closeLabel?: string;
	className?: string;
	style?: CSSProperties;
};
type Toast = AtmosphereToastOptions & {id: string; duration: number};
const Context = createContext<AtmosphereToastApi | null>(null);
export function useAtmosphereToast() {
	const api = useContext(Context);
	if (!api) throw new Error("useAtmosphereToast requires AtmosphereToastProvider");
	return api;
}
function ToastItem({
	toast,
	closeLabel,
	onDismiss,
}: {
	toast: Toast;
	closeLabel: string;
	onDismiss: (id: string) => void;
}) {
	const [hover, setHover] = useState(false),
		[focus, setFocus] = useState(false),
		[hidden, setHidden] = useState(false);
	const remaining = useRef(toast.duration);
	useEffect(() => {
		const visibility = () => setHidden(document.hidden);
		visibility();
		document.addEventListener("visibilitychange", visibility);
		return () => document.removeEventListener("visibilitychange", visibility);
	}, []);
	useEffect(() => {
		if (hover || focus || hidden || toast.tone === "error" || toast.duration <= 0) return;
		const start = performance.now();
		const timer = setTimeout(() => onDismiss(toast.id), Math.max(0, remaining.current));
		return () => {
			clearTimeout(timer);
			remaining.current -= performance.now() - start;
		};
	}, [hover, focus, hidden, toast, onDismiss]);
	return (
		<li
			className={styles.toast}
			data-tone={toast.tone ?? "info"}
			onMouseEnter={() => setHover(true)}
			onMouseLeave={() => setHover(false)}
			onFocusCapture={() => setFocus(true)}
			onBlurCapture={event => {
				if (!event.currentTarget.contains(event.relatedTarget)) setFocus(false);
			}}
		>
			<div className={styles.content}>
				<strong>{toast.title}</strong>
				{toast.description && <p>{toast.description}</p>}
			</div>
			<AtmosphereIconButton label={closeLabel} onClick={() => onDismiss(toast.id)}>
				<CloseIcon size={20} />
			</AtmosphereIconButton>
		</li>
	);
}
export function AtmosphereToastProvider({
	children,
	duration = 5000,
	max = 3,
	label = uiText("Уведомления"),
	closeLabel = uiText("Закрыть уведомление"),
	className,
	style,
}: AtmosphereToastProviderProps) {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const [announcement, setAnnouncement] = useState("");
	const serial = useRef(0);
	const dismiss = useCallback(
		(id: string) => setToasts(current => current.filter(t => t.id !== id)),
		[]
	);
	const show = useCallback(
		(options: AtmosphereToastOptions) => {
			const id = `a00-toast-${++serial.current}`;
			setToasts(current => {
				const next = [
					...current.filter(
						t =>
							t.title !== options.title ||
							t.description !== options.description ||
							t.tone !== options.tone
					),
					{...options, id, duration: options.duration ?? duration},
				];
				const limit = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 3;
				while (next.length > limit) {
					const index = next.findIndex(t => t.tone !== "error");
					if (index < 0) break;
					next.splice(index, 1);
				}
				return next;
			});
			setAnnouncement([options.title, options.description].filter(Boolean).join(". "));
			return id;
		},
		[duration, max]
	);
	const api = useMemo(() => ({show, dismiss}), [show, dismiss]);
	return (
		<Context.Provider value={api}>
			{children}
			<div className={base.srOnly} role="status" aria-live="polite" aria-atomic="true">
				{announcement}
			</div>
			<section
				aria-label={label}
				className={cn(base.base, styles.region, className)}
				style={style}
			>
				<ol className={styles.list}>
					{toasts.map(toast => (
						<ToastItem
							key={toast.id}
							toast={toast}
							closeLabel={closeLabel}
							onDismiss={dismiss}
						/>
					))}
				</ol>
			</section>
		</Context.Provider>
	);
}
