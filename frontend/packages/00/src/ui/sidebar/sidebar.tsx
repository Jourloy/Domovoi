"use client";
import {
	cloneElement,
	createContext,
	isValidElement,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
	type ComponentProps,
	type CSSProperties,
	type ReactNode,
} from "react";
import {mergeProps} from "@base-ui/react/merge-props";
import {useRender} from "@base-ui/react/use-render";
import {PanelLeftIcon} from "lucide-react";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {cn} from "../../utils";
import {Button} from "../button";
import {Input} from "../input";
import {Separator} from "../separator";
import {Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle} from "../sheet";
import {Skeleton} from "../skeleton";
import {Tooltip, TooltipContent, TooltipProvider, TooltipTrigger} from "../tooltip";
import styles from "./sidebar.module.css";
import {useIsMobile} from "./use-mobile";
import {
	sidebarMenuButtonVariants,
	type SidebarMenuButtonSize,
	type SidebarMenuButtonVariant,
	type SidebarMenuButtonVariantProps,
} from "./variants";
import {uiText} from "../../locale";

/** Default cookie that remembers whether the sidebar is open. The same name as in shadcn, so a server layout can read it. */
const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
/** The default key of the shortcut: ⌘B and Ctrl+B. */
const SIDEBAR_KEYBOARD_SHORTCUT = "b";

export type SidebarSide = "left" | "right";
/** `frame` is the side panel of a framed page (00.md section 20.2): a panel on the graphite bezel. */
export type SidebarVariant = "sidebar" | "floating" | "inset" | "frame";
export type SidebarCollapsible = "offcanvas" | "icon" | "none";
/** `ink` is the dark plate of the library, `paper` the light one (the ground of the page). */
export type SidebarTone = "ink" | "paper";
/** `card` is one page; `panels` is a column of separate panels (`AtmospherePanel`) that stand on the ground of the frame. */
export type SidebarInsetLayout = "card" | "panels";
/** `dash` puts the long dash of `AtmosphereFrameNav` before the label of a row (00.md section 20.2). */
export type SidebarMenuMarker = "dash";

type SidebarContextProps = {
	state: "expanded" | "collapsed";
	open: boolean;
	setOpen: (open: boolean) => void;
	openMobile: boolean;
	setOpenMobile: (open: boolean) => void;
	isMobile: boolean;
	toggleSidebar: () => void;
};

type SidebarInternalContextProps = {
	/** `--ui-sidebar-*` values of the provider, copied onto the mobile sheet (it lives in a portal, outside the provider). */
	mobileTokens: CSSProperties | undefined;
};

const SidebarContext = createContext<SidebarContextProps | null>(null);
const SidebarInternalContext = createContext<SidebarInternalContextProps>({mobileTokens: undefined});
const SidebarSideContext = createContext<SidebarSide>("left");

/** State of the nearest `<SidebarProvider>`: open or collapsed, the mobile sheet, and the controls to change both. */
function useSidebar() {
	const context = useContext(SidebarContext);
	if (!context) {
		throw new Error("useSidebar must be used within a SidebarProvider.");
	}
	return context;
}

/**
 * The custom properties a product overrides to restyle the rail. The mobile sheet is rendered in a portal, outside the
 * provider, so it cannot inherit them: the provider reads them when the sheet opens and hands them to the sheet.
 */
const forwardedTokens = [
	"--ui-sidebar-surface",
	"--ui-sidebar-text",
	"--ui-sidebar-muted",
	"--ui-sidebar-raised",
	"--ui-sidebar-active",
	"--ui-sidebar-on-active",
	"--ui-sidebar-border",
	"--ui-sidebar-control-border",
	"--ui-sidebar-focus",
	"--ui-sidebar-width-mobile",
	"--a00-sidebar-surface",
	"--a00-sidebar-raised",
	"--a00-sidebar-text",
	"--a00-sidebar-muted",
	"--a00-sidebar-border",
	"--a00-sidebar-control-border",
	"--a00-sidebar-accent",
	"--a00-sidebar-on-accent",
	"--a00-sidebar-focus",
] as const;

function readTokens(element: HTMLElement | null): CSSProperties | undefined {
	if (!element) return undefined;
	const computed = getComputedStyle(element);
	const tokens: Record<string, string> = {};
	for (const name of forwardedTokens) {
		const value = computed.getPropertyValue(name).trim();
		if (value) tokens[name] = value;
	}
	return Object.keys(tokens).length > 0 ? (tokens as CSSProperties) : undefined;
}

/** True where the key press belongs to a rich-text field: there Ctrl+B means bold. */
function isRichText(target: EventTarget | null) {
	return target instanceof HTMLElement && target.isContentEditable;
}

export type SidebarProviderProps = ComponentProps<"div"> & {
	/** Initial state when the provider is not controlled. Default `true` (expanded). */
	defaultOpen?: boolean;
	/** Controlled state of the desktop sidebar. */
	open?: boolean;
	/** Called with the new state. Pair it with `open`. */
	onOpenChange?: (open: boolean) => void;
	/**
	 * The key that toggles the sidebar together with ⌘ or Ctrl. `true` (default) is `b`, a letter picks another key, `false`
	 * turns the shortcut off. Not in shadcn: with two sidebars on a page each of them needs its own key.
	 */
	keyboardShortcut?: boolean | string;
	/**
	 * The cookie that keeps the desktop state between visits. Default `sidebar_state` (the name of shadcn). Every sidebar of one
	 * origin that keeps the default shares one saved state, so give each menu its own name (`"app_menu_state"`), and `false` to
	 * a sidebar that must not remember anything (a demo, a preview). A server layout reads the same name and passes
	 * `defaultOpen`. Not in shadcn.
	 */
	cookieName?: string | false;
};

/**
 * Holds the open state (desktop) and the sheet state (mobile), listens to ⌘B and Ctrl+B, and remembers the desktop state
 * in a cookie (`sidebar_state` unless `cookieName` says otherwise). Wrap the sidebar and the page content in it.
 */
function SidebarProvider({
	defaultOpen = true,
	open: openProp,
	onOpenChange: setOpenProp,
	keyboardShortcut = true,
	cookieName = SIDEBAR_COOKIE_NAME,
	className,
	style,
	children,
	...props
}: SidebarProviderProps) {
	const isMobile = useIsMobile();
	const wrapperRef = useRef<HTMLDivElement>(null);
	const [openMobile, setOpenMobileState] = useState(false);
	const [mobileTokens, setMobileTokens] = useState<CSSProperties | undefined>(undefined);

	// The internal state of the sidebar. openProp and setOpenProp control it from outside.
	const [openState, setOpenState] = useState(defaultOpen);
	const open = openProp ?? openState;
	const setOpen = useCallback(
		(value: boolean) => {
			if (setOpenProp) {
				setOpenProp(value);
			} else {
				setOpenState(value);
			}
			// Keeps the state between visits, unless the sidebar is told to remember nothing.
			if (cookieName !== false) {
				document.cookie = `${cookieName}=${value}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}; samesite=lax`;
			}
		},
		[setOpenProp, cookieName]
	);

	// Growing the window past 1024px unmounts the sheet; its open state must not wait for the next time the window shrinks.
	useEffect(() => {
		if (!isMobile) setOpenMobileState(false);
	}, [isMobile]);

	const setOpenMobile = useCallback((value: boolean) => {
		if (value) setMobileTokens(readTokens(wrapperRef.current));
		setOpenMobileState(value);
	}, []);

	const toggleSidebar = useCallback(() => {
		return isMobile ? setOpenMobile(!openMobile) : setOpen(!open);
	}, [isMobile, open, openMobile, setOpen, setOpenMobile]);

	// The keyboard shortcut. `code` as well as `key`: on a Russian layout the B key types «и».
	const shortcutKey =
		keyboardShortcut === false
			? null
			: typeof keyboardShortcut === "string" && keyboardShortcut.length === 1
				? keyboardShortcut.toLowerCase()
				: SIDEBAR_KEYBOARD_SHORTCUT;
	useEffect(() => {
		if (!shortcutKey) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			const isShortcut = event.key.toLowerCase() === shortcutKey || event.code === `Key${shortcutKey.toUpperCase()}`;
			if (!isShortcut || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
			if (event.defaultPrevented || isRichText(event.target)) return;
			event.preventDefault();
			toggleSidebar();
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [shortcutKey, toggleSidebar]);

	// data-state="expanded" or "collapsed" is the hook the stylesheet and the consumer's CSS use.
	const state = open ? "expanded" : "collapsed";

	const contextValue = useMemo<SidebarContextProps>(
		() => ({state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar}),
		[state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar]
	);
	const internalValue = useMemo<SidebarInternalContextProps>(() => ({mobileTokens}), [mobileTokens]);

	return (
		<SidebarContext.Provider value={contextValue}>
			<SidebarInternalContext.Provider value={internalValue}>
				<TooltipProvider>
					<div
						ref={wrapperRef}
						data-slot="sidebar-wrapper"
						style={style}
						className={cn("group/sidebar-wrapper", styles.wrapper, className)}
						{...props}
					>
						{children}
					</div>
				</TooltipProvider>
			</SidebarInternalContext.Provider>
		</SidebarContext.Provider>
	);
}

export type SidebarProps = ComponentProps<"div"> & {
	/** The edge the sidebar is attached to. Default `left`. */
	side?: SidebarSide;
	/**
	 * `sidebar` (flush, with a divider), `floating` (a card with a gap around it), `inset` (the page is a card on the
	 * sidebar's ground) or `frame` (the side panel of a framed page: a panel on the
	 * graphite bezel, the page next to it a panel or a column of panels).
	 */
	variant?: SidebarVariant;
	/** `offcanvas` slides out of the screen, `icon` shrinks to a column of icons, `none` never collapses. */
	collapsible?: SidebarCollapsible;
	/**
	 * `ink` (default) is the dark plate; with `variant="frame"` it also takes the ink scope (00.md section 20). `paper` is the light
	 * plate on the ground of the page: the recipe of the light rail (README) as a prop. `--ui-sidebar-*` still win over both.
	 */
	tone?: SidebarTone;
	/** Accessible name of the mobile sheet. Default «Боковая панель». */
	mobileTitle?: string;
	/** Accessible description of the mobile sheet. */
	mobileDescription?: string;
};

/**
 * The panel. On a screen at least 1024px wide it is attached to the edge; below that it becomes a sheet
 * (`@jourloy/00/ui/sheet`) opened by the trigger. `className` and the other props go to the panel itself.
 */
function Sidebar({
	side = "left",
	variant = "sidebar",
	collapsible = "offcanvas",
	tone = "ink",
	className,
	children,
	dir,
	mobileTitle = uiText("Боковая панель"),
	mobileDescription = uiText("Разделы и действия приложения."),
	style,
	...props
}: SidebarProps) {
	const {isMobile, state, openMobile, setOpenMobile} = useSidebar();
	const {mobileTokens} = useContext(SidebarInternalContext);
	const toneClass = tone === "paper" ? styles.tonePaper : undefined;
	// The panel of a framed page takes the ink scope (the class and `data-a00-surface="ink"`): its rows, avatars and keys read the
	// dark token map, whatever the page around it is.
	const ink = variant === "frame" && tone === "ink" ? atmosphereInkSurfaceProps(styles.toneInk) : undefined;

	if (collapsible === "none") {
		return (
			<SidebarSideContext.Provider value={side}>
				<div
					data-slot="sidebar"
					data-tone={tone}
					dir={dir}
					style={style}
					className={cn(styles.static, toneClass, className)}
					{...props}
				>
					{children}
				</div>
			</SidebarSideContext.Provider>
		);
	}

	if (isMobile) {
		return (
			<SidebarSideContext.Provider value={side}>
				{/* The panel is a sheet in a portal now. This anchor keeps the variant and the tone in the page, where the stylesheet
				    reads them (`:has()`): the framed page keeps its bezel and its panels while the panel is a sheet. */}
				<span hidden data-slot="sidebar-anchor" data-variant={variant} data-tone={tone} data-side={side} className={styles.anchor} />
				<Sheet open={openMobile} onOpenChange={setOpenMobile}>
					<SheetContent
						dir={dir}
						data-sidebar="sidebar"
						data-slot="sidebar"
						data-mobile="true"
						data-tone={tone}
						{...(ink ? {"data-a00-surface": ink["data-a00-surface"]} : {})}
						className={cn(styles.mobile, toneClass, ink?.className, className)}
						style={{...mobileTokens, ...style}}
						side={side}
						showCloseButton={false}
						{...props}
					>
						<SheetHeader className={styles.srOnly}>
							<SheetTitle>{mobileTitle}</SheetTitle>
							<SheetDescription>{mobileDescription}</SheetDescription>
						</SheetHeader>
						<div className={styles.mobileInner}>{children}</div>
					</SheetContent>
				</Sheet>
			</SidebarSideContext.Provider>
		);
	}

	return (
		<SidebarSideContext.Provider value={side}>
			<div
				className={cn(styles.sidebar, "group peer", toneClass)}
				data-state={state}
				data-collapsible={state === "collapsed" ? collapsible : ""}
				data-variant={variant}
				data-side={side}
				data-tone={tone}
				data-slot="sidebar"
			>
				{/* This is what handles the sidebar gap on desktop. */}
				<div data-slot="sidebar-gap" className={styles.gap} />
				<div
					data-slot="sidebar-container"
					data-side={side}
					dir={dir}
					style={style}
					{...(ink ? {"data-a00-surface": ink["data-a00-surface"]} : {})}
					className={cn(styles.container, ink?.className, className)}
					{...props}
				>
					<div data-sidebar="sidebar" data-slot="sidebar-inner" className={styles.inner}>
						{children}
					</div>
				</div>
			</div>
		</SidebarSideContext.Provider>
	);
}

export type SidebarTriggerProps = ComponentProps<typeof Button>;

/** A ghost icon button that toggles the sidebar (the sheet on a phone). Named «Переключить боковую панель». */
function SidebarTrigger({className, onClick, ...props}: SidebarTriggerProps) {
	const {toggleSidebar, isMobile, open, openMobile} = useSidebar();
	return (
		<Button
			data-sidebar="trigger"
			data-slot="sidebar-trigger"
			variant="ghost"
			size="icon-sm"
			aria-expanded={isMobile ? openMobile : open}
			className={cn(styles.trigger, className)}
			onClick={event => {
				onClick?.(event);
				if (!event.defaultPrevented) toggleSidebar();
			}}
			{...props}
		>
			<PanelLeftIcon strokeWidth={1.5} aria-hidden="true" className={styles.triggerIcon} />
			<span className={styles.srOnly}>{uiText("Переключить боковую панель")}</span>
		</Button>
	);
}

export type SidebarRailProps = ComponentProps<"button">;

/**
 * A thin strip on the inner edge of the panel: a click toggles the sidebar. For the pointer only: it is out of the tab order and
 * hidden from assistive technology, because `SidebarTrigger` is the control with the same name and the same effect; a second
 * button of that name would be read as a duplicate. The `aria-label` stays for the tooltip of the strip and for a test.
 */
function SidebarRail({className, ...props}: SidebarRailProps) {
	const {toggleSidebar} = useSidebar();
	return (
		<button
			type="button"
			data-sidebar="rail"
			data-slot="sidebar-rail"
			aria-label={uiText("Переключить боковую панель")}
			aria-hidden="true"
			tabIndex={-1}
			onClick={toggleSidebar}
			title={uiText("Переключить боковую панель")}
			className={cn(styles.rail, className)}
			{...props}
		/>
	);
}

export type SidebarInsetProps = useRender.ComponentProps<"main"> &
	ComponentProps<"main"> & {
		/**
		 * `card` (default) is one page. `panels` is a column of separate panels: with `variant="frame"` the seams between them
		 * are the bezel of the frame; in other variants it is a plain page area with no card around it.
		 */
		layout?: SidebarInsetLayout;
	};

/**
 * The page next to the sidebar: a `<main>`. With `variant="inset"` it becomes a card on the sidebar's ground; with
 * `variant="frame"` a panel (or, with `layout="panels"`, the column of the panels you put in it)
 * in the bezel. Not in shadcn: `render={<div />}` swaps the tag, for a layout that lies inside a page that already has its own
 * `<main>` (a page has one main landmark, and it cannot sit inside another landmark).
 */
function SidebarInset({className, render, layout = "card", ...props}: SidebarInsetProps) {
	return useRender({
		defaultTagName: "main",
		props: mergeProps<"main">({className: cn(styles.inset, className)}, props),
		render,
		state: {slot: "sidebar-inset", layout},
	});
}

export type SidebarInputProps = ComponentProps<typeof Input>;

/** A search field for the sidebar header. Hidden when the sidebar shrinks to icons. */
function SidebarInput({className, ...props}: SidebarInputProps) {
	return (
		<Input
			data-slot="sidebar-input"
			data-sidebar="input"
			className={cn(styles.input, className)}
			{...props}
		/>
	);
}

export type SidebarHeaderProps = ComponentProps<"div">;

function SidebarHeader({className, ...props}: SidebarHeaderProps) {
	return <div data-slot="sidebar-header" data-sidebar="header" className={cn(styles.header, className)} {...props} />;
}

export type SidebarFooterProps = ComponentProps<"div">;

function SidebarFooter({className, ...props}: SidebarFooterProps) {
	return <div data-slot="sidebar-footer" data-sidebar="footer" className={cn(styles.footer, className)} {...props} />;
}

export type SidebarSeparatorProps = ComponentProps<typeof Separator>;

function SidebarSeparator({className, ...props}: SidebarSeparatorProps) {
	return (
		<Separator
			data-slot="sidebar-separator"
			data-sidebar="separator"
			className={cn(styles.separator, className)}
			{...props}
		/>
	);
}

export type SidebarContentProps = ComponentProps<"div">;

/** The scrollable region between the header and the footer. */
function SidebarContent({className, ...props}: SidebarContentProps) {
	return <div data-slot="sidebar-content" data-sidebar="content" className={cn(styles.content, className)} {...props} />;
}

export type SidebarGroupProps = ComponentProps<"div">;

function SidebarGroup({className, ...props}: SidebarGroupProps) {
	return <div data-slot="sidebar-group" data-sidebar="group" className={cn(styles.group, className)} {...props} />;
}

export type SidebarGroupLabelProps = useRender.ComponentProps<"div"> & ComponentProps<"div">;

/** The title of a group. With `render={<CollapsibleTrigger />}` it becomes a button that opens and closes the group. */
function SidebarGroupLabel({className, render, ...props}: SidebarGroupLabelProps) {
	return useRender({
		defaultTagName: "div",
		props: mergeProps<"div">({className: cn(styles.groupLabel, className)}, props),
		render,
		state: {slot: "sidebar-group-label", sidebar: "group-label"},
	});
}

export type SidebarGroupActionProps = useRender.ComponentProps<"button"> & ComponentProps<"button">;

/** A small action in the corner of a group (add, filter…). Give it an accessible name. */
function SidebarGroupAction({className, render, ...props}: SidebarGroupActionProps) {
	return useRender({
		defaultTagName: "button",
		props: mergeProps<"button">(
			{className: cn(styles.groupAction, className), type: render ? undefined : "button"},
			props
		),
		render,
		state: {slot: "sidebar-group-action", sidebar: "group-action"},
	});
}

export type SidebarGroupContentProps = ComponentProps<"div">;

function SidebarGroupContent({className, ...props}: SidebarGroupContentProps) {
	return (
		<div
			data-slot="sidebar-group-content"
			data-sidebar="group-content"
			className={cn(styles.groupContent, className)}
			{...props}
		/>
	);
}

export type SidebarMenuProps = ComponentProps<"ul">;

function SidebarMenu({className, ...props}: SidebarMenuProps) {
	return <ul data-slot="sidebar-menu" data-sidebar="menu" className={cn(styles.menu, className)} {...props} />;
}

export type SidebarMenuItemProps = ComponentProps<"li">;

function SidebarMenuItem({className, ...props}: SidebarMenuItemProps) {
	return <li data-slot="sidebar-menu-item" data-sidebar="menu-item" className={cn("group/menu-item", styles.menuItem, className)} {...props} />;
}

export type SidebarMenuButtonProps = useRender.ComponentProps<"button"> &
	ComponentProps<"button"> &
	SidebarMenuButtonVariantProps & {
		/** The row is the current page: it gets a plate, weight 600 and, as a link, `aria-current="page"`. */
		isActive?: boolean;
		/** A tooltip with the row's name, shown while the sidebar is shrunk to icons. A string or the props of `TooltipContent`. */
		tooltip?: string | ComponentProps<typeof TooltipContent>;
		/**
		 * `dash` puts the long dash of `AtmosphereFrameNav` before the label, for a row without an icon (a catalog, documentation).
		 * The row is the dash row of the frame (muted label, the current one with the full dash and no plate).
		 */
		marker?: SidebarMenuMarker;
	};

/**
 * A row of the menu: a `<button>`, or the element you pass to `render` (`<a href>`, `<Link>`). In a link, `isActive`
 * sets `aria-current="page"`; pass your own `aria-current` to change it.
 */
function SidebarMenuButton({
	render,
	isActive = false,
	variant,
	size,
	tooltip,
	marker,
	className,
	children,
	...props
}: SidebarMenuButtonProps) {
	const {isMobile, state} = useSidebar();
	const side = useContext(SidebarSideContext);
	const resolvedSize = size ?? "default";
	// The marker goes before the text of the row. An element passed to `render` that carries the text itself (`render={<a>text</a>}`)
	// wins over `children` when Base UI merges the props, so the marker would be lost: it is put into that element, before its own
	// children, which stay.
	const markerNode = marker ? <span data-sidebar="menu-marker" aria-hidden="true" className={styles.marker} /> : null;
	const ownChildren = isValidElement<{children?: ReactNode}>(render) ? render.props.children : undefined;
	const withMarker = (
		<>
			{markerNode}
			{ownChildren}
		</>
	);
	const target =
		marker && isValidElement<{children?: ReactNode}>(render) && ownChildren !== undefined
			? cloneElement(render, {children: withMarker})
			: render;
	const comp = useRender({
		defaultTagName: "button",
		props: mergeProps<"button">(
			{
				className: sidebarMenuButtonVariants({variant, size: resolvedSize, className}),
				type: render ? undefined : "button",
				"aria-current": isActive && render ? "page" : undefined,
				children: marker ? (
					<>
						{markerNode}
						{children}
					</>
				) : (
					children
				),
			},
			props
		),
		render: !tooltip ? target : <TooltipTrigger render={target} />,
		state: {
			slot: "sidebar-menu-button",
			sidebar: "menu-button",
			size: resolvedSize,
			active: isActive,
			marker,
			// `data-a00-nav-target`: a landing place of the exit of `LoadingScreen` (`exiting`), whose letters fly into the
			// visible rows. It changes neither the look nor the behaviour of the row.
			"a00-nav-target": true,
		},
	});

	if (!tooltip) {
		return comp;
	}

	const tooltipProps = typeof tooltip === "string" ? {children: tooltip} : tooltip;
	// A tooltip only helps where the label is hidden: a collapsed rail on a screen that has one.
	return (
		<Tooltip disabled={state !== "collapsed" || isMobile}>
			{comp}
			<TooltipContent side={side === "left" ? "right" : "left"} align="center" {...tooltipProps} />
		</Tooltip>
	);
}

export type SidebarMenuActionProps = useRender.ComponentProps<"button"> &
	ComponentProps<"button"> & {
		/** Show the action only while the row is hovered or has focus (a pointer with hover; touch screens always show it). */
		showOnHover?: boolean;
	};

/** An action at the end of a row (more, add). Put it after the `SidebarMenuButton` inside the same `SidebarMenuItem`. */
function SidebarMenuAction({className, render, showOnHover = false, ...props}: SidebarMenuActionProps) {
	return useRender({
		defaultTagName: "button",
		props: mergeProps<"button">(
			{className: cn(styles.menuAction, className), type: render ? undefined : "button"},
			props
		),
		render,
		state: {
			slot: "sidebar-menu-action",
			sidebar: "menu-action",
			"show-on-hover": showOnHover,
		},
	});
}

export type SidebarMenuBadgeProps = ComponentProps<"div">;

/** A count at the end of a row. Not interactive; the number is read as part of the row. */
function SidebarMenuBadge({className, ...props}: SidebarMenuBadgeProps) {
	return (
		<div
			data-slot="sidebar-menu-badge"
			data-sidebar="menu-badge"
			className={cn(styles.menuBadge, className)}
			{...props}
		/>
	);
}

export type SidebarMenuSkeletonProps = ComponentProps<"div"> & {
	/** Draws a square for the icon before the text bar. */
	showIcon?: boolean;
};

/** A placeholder for a row that is loading. The bar has a width between 50 % and 90 % that stays the same on the server and in the browser. */
function SidebarMenuSkeleton({className, showIcon = false, ...props}: SidebarMenuSkeletonProps) {
	// A random width would differ between the server and the browser render. The id is stable across both, so it picks the width.
	const id = useId();
	const width = useMemo(() => {
		let hash = 0;
		for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 1000;
		return `${50 + (hash % 41)}%`;
	}, [id]);
	return (
		<div
			data-slot="sidebar-menu-skeleton"
			data-sidebar="menu-skeleton"
			className={cn(styles.menuSkeleton, className)}
			{...props}
		>
			{showIcon && <Skeleton className={styles.skeletonIcon} data-sidebar="menu-skeleton-icon" />}
			<Skeleton
				className={styles.skeletonText}
				data-sidebar="menu-skeleton-text"
				style={{"--skeleton-width": width} as CSSProperties}
			/>
		</div>
	);
}

export type SidebarMenuSubProps = ComponentProps<"ul">;

/** The nested list under a row. Hidden when the sidebar shrinks to icons. */
function SidebarMenuSub({className, ...props}: SidebarMenuSubProps) {
	return <ul data-slot="sidebar-menu-sub" data-sidebar="menu-sub" className={cn(styles.menuSub, className)} {...props} />;
}

export type SidebarMenuSubItemProps = ComponentProps<"li">;

function SidebarMenuSubItem({className, ...props}: SidebarMenuSubItemProps) {
	return (
		<li
			data-slot="sidebar-menu-sub-item"
			data-sidebar="menu-sub-item"
			className={cn("group/menu-sub-item", styles.menuSubItem, className)}
			{...props}
		/>
	);
}

export type SidebarMenuSubButtonProps = useRender.ComponentProps<"a"> &
	ComponentProps<"a"> & {
		size?: "sm" | "md";
		isActive?: boolean;
	};

/** A link of the nested list: an `<a>` by default. `isActive` sets `aria-current="page"`. */
function SidebarMenuSubButton({render, size = "md", isActive = false, className, ...props}: SidebarMenuSubButtonProps) {
	return useRender({
		defaultTagName: "a",
		props: mergeProps<"a">(
			{className: cn(styles.menuSubButton, className), "aria-current": isActive ? "page" : undefined},
			props
		),
		render,
		state: {
			slot: "sidebar-menu-sub-button",
			sidebar: "menu-sub-button",
			size,
			active: isActive,
		},
	});
}

export {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarInput,
	SidebarInset,
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
	SidebarProvider,
	SidebarRail,
	SidebarSeparator,
	SidebarTrigger,
	useSidebar,
};
export type {SidebarMenuButtonSize, SidebarMenuButtonVariant, SidebarMenuButtonVariantProps};
