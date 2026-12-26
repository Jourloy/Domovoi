"use client";
import {useEffect, type ReactNode} from "react";
import {Toast as ToastPrimitive} from "@base-ui/react/toast";
import {
	CircleCheckIcon,
	InfoIcon,
	LoaderCircleIcon,
	OctagonXIcon,
	TriangleAlertIcon,
	XIcon,
} from "lucide-react";
import {mergeClassName, usePortalContainer} from "../_internal";
import {Button} from "../button";
import styles from "./toast.module.css";
import {uiText} from "../../locale";

/**
 * Types the built-in renderer knows (the same set as shadcn): `success`, `info`, `warning`, `error`, `loading`.
 * `danger` and `destructive` are accepted as synonyms of `error` for callers that think in 00 status names.
 * Any other string is a neutral toast.
 */
export type ToastType = "success" | "info" | "warning" | "error" | "danger" | "destructive" | "loading" | (string & {});

export type ToastProviderProps = ToastPrimitive.Provider.Props;
export type ToastPortalProps = ToastPrimitive.Portal.Props;
export type ToastViewportProps = ToastPrimitive.Viewport.Props;
export type ToastProps = ToastPrimitive.Root.Props;
export type ToastContentProps = ToastPrimitive.Content.Props;
export type ToastTitleProps = ToastPrimitive.Title.Props;
export type ToastDescriptionProps = ToastPrimitive.Description.Props;
export type ToastActionProps = ToastPrimitive.Action.Props;
export type ToastCloseProps = ToastPrimitive.Close.Props;

/** Service texts of the toaster. All are Russian by default and can be replaced one by one. */
export type ToastLabels = {
	/** Name of the region that holds the toasts (what F6 jumps to). */
	viewport?: string;
	/** Name of the close button of a toast. */
	close?: string;
	/** Hidden status word read before the text of a toast, per type. */
	success?: string;
	info?: string;
	warning?: string;
	error?: string;
	loading?: string;
};

export type ToasterProps = ToastPrimitive.Provider.Props & {
	labels?: ToastLabels;
};

const defaultLabels = {
	get viewport() {
		return uiText("Уведомления");
	},
	get close() {
		return uiText("Закрыть уведомление");
	},
	get success() {
		return uiText("Успешно");
	},
	get info() {
		return uiText("Информация");
	},
	get warning() {
		return uiText("Предупреждение");
	},
	get error() {
		return uiText("Ошибка");
	},
	get loading() {
		return uiText("Загрузка");
	},
} satisfies Required<ToastLabels>;

/** Defaults with the given labels on top. A label passed as `undefined` keeps its default instead of printing "undefined". */
function resolveLabels(labels: ToastLabels | undefined): Required<ToastLabels> {
	const resolved: Required<ToastLabels> = {...defaultLabels};
	if (labels) {
		for (const key of Object.keys(defaultLabels) as (keyof ToastLabels)[]) {
			const value = labels[key];
			if (value !== undefined) resolved[key] = value;
		}
	}
	return resolved;
}

type Tone = "success" | "info" | "warning" | "danger" | "loading" | "neutral";

function toneOf(type: string | undefined): Tone {
	switch (type) {
		case "success":
		case "info":
		case "warning":
		case "loading":
			return type;
		case "error":
		case "danger":
		case "destructive":
			return "danger";
		default:
			return "neutral";
	}
}

/** The shared manager: `toast.add({...})` works anywhere, once a `<Toaster />` is mounted. */
const toast = ToastPrimitive.createToastManager();
const createToastManager = ToastPrimitive.createToastManager;
const useToastManager = ToastPrimitive.useToastManager;

function ToastProvider(props: ToastProviderProps) {
	return <ToastPrimitive.Provider {...props} />;
}

/** Renders into the root of the nearest `AtmosphereTheme`, so the toasts see the theme's `--a00-*` overrides. */
function ToastPortal(props: ToastPortalProps) {
	const container = usePortalContainer();
	return <ToastPrimitive.Portal data-slot="toast-portal" container={container} {...props} />;
}

function ToastViewport({className, ...props}: ToastViewportProps) {
	return (
		<ToastPrimitive.Viewport
			data-slot="toast-viewport"
			aria-label={defaultLabels.viewport}
			className={mergeClassName(styles.viewport, className)}
			{...props}
		/>
	);
}

function Toast({className, ...props}: ToastProps) {
	return (
		<ToastPrimitive.Root
			data-slot="toast"
			className={mergeClassName(styles.toast, className)}
			{...props}
		/>
	);
}

function ToastContent({className, ...props}: ToastContentProps) {
	return (
		<ToastPrimitive.Content
			data-slot="toast-content"
			className={mergeClassName(styles.content, className)}
			{...props}
		/>
	);
}

function ToastTitle({className, ...props}: ToastTitleProps) {
	return (
		<ToastPrimitive.Title
			data-slot="toast-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function ToastDescription({className, ...props}: ToastDescriptionProps) {
	return (
		<ToastPrimitive.Description
			data-slot="toast-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

function ToastAction({
	className,
	render = <Button variant="outline" size="sm" />,
	...props
}: ToastActionProps) {
	return (
		<ToastPrimitive.Action
			data-slot="toast-action"
			render={render}
			className={mergeClassName(styles.action, className)}
			{...props}
		/>
	);
}

function ToastClose({
	className,
	children,
	render = <Button variant="ghost" size="icon-sm" />,
	...props
}: ToastCloseProps) {
	return (
		<ToastPrimitive.Close
			data-slot="toast-close"
			aria-label={defaultLabels.close}
			render={render}
			className={mergeClassName(styles.close, className)}
			{...props}
		>
			{children ?? <XIcon strokeWidth={1.5} aria-hidden="true" />}
		</ToastPrimitive.Close>
	);
}

function ToastIcon({type, labels}: {type: string | undefined; labels: Required<ToastLabels>}) {
	const tone = toneOf(type);
	let icon: ReactNode = null;
	let word: string | null = null;
	if (tone === "success") {
		icon = <CircleCheckIcon strokeWidth={1.5} aria-hidden="true" />;
		word = labels.success;
	} else if (tone === "info") {
		icon = <InfoIcon strokeWidth={1.5} aria-hidden="true" />;
		word = labels.info;
	} else if (tone === "warning") {
		icon = <TriangleAlertIcon strokeWidth={1.5} aria-hidden="true" />;
		word = labels.warning;
	} else if (tone === "danger") {
		icon = <OctagonXIcon strokeWidth={1.5} aria-hidden="true" />;
		word = labels.error;
	} else if (tone === "loading") {
		icon = <LoaderCircleIcon strokeWidth={1.5} className={styles.spin} aria-hidden="true" />;
		word = labels.loading;
	}
	if (!icon) {
		return null;
	}
	return (
		<span data-slot="toast-icon" data-tone={tone} className={styles.icon}>
			{icon}
			<span className={styles.status}>{word}.</span>
		</span>
	);
}

/**
 * Draws every toast the manager holds. An error toast without an explicit `timeout` is made permanent here: a
 * critical error stays until the person closes it (00.md section 10.6). Passing `timeout` yourself wins.
 */
function ToastList({labels}: {labels: Required<ToastLabels>}) {
	const manager = ToastPrimitive.useToastManager();
	const {toasts} = manager;
	useEffect(() => {
		for (const item of toasts) {
			if (
				toneOf(item.type) === "danger" &&
				item.timeout === undefined &&
				item.transitionStatus !== "ending"
			) {
				manager.update(item.id, {timeout: 0});
			}
		}
	}, [toasts, manager]);

	return toasts.map(item => (
		<Toast key={item.id} toast={item}>
			<ToastContent>
				<ToastIcon type={item.type} labels={labels} />
				<div className={styles.text}>
					<ToastTitle />
					<ToastDescription />
					<ToastAction />
				</div>
				<ToastClose aria-label={labels.close} />
			</ToastContent>
		</Toast>
	));
}

/**
 * Provider, portal, viewport and the list in one: mount it once (inside the demo, in the layout of an application)
 * and call `toast.add(...)` from anywhere. Extra children are rendered next to the toasts, inside the provider, so
 * they can use `useToastManager()`.
 */
function Toaster({children, toastManager = toast, labels, ...props}: ToasterProps) {
	const resolved = resolveLabels(labels);
	return (
		<ToastProvider toastManager={toastManager} {...props}>
			{children}
			<ToastPortal>
				<ToastViewport aria-label={resolved.viewport}>
					<ToastList labels={resolved} />
				</ToastViewport>
			</ToastPortal>
		</ToastProvider>
	);
}

export {
	Toast,
	ToastAction,
	ToastClose,
	ToastContent,
	ToastDescription,
	ToastPortal,
	ToastProvider,
	ToastTitle,
	ToastViewport,
	Toaster,
	createToastManager,
	toast,
	useToastManager,
};
