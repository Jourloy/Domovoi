"use client";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	type ComponentProps,
	type KeyboardEvent,
} from "react";
import useEmblaCarousel, {type UseEmblaCarouselType} from "embla-carousel-react";
import {ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon} from "lucide-react";
import {useDirection} from "@base-ui/react/direction-provider";
import {cn} from "../../utils";
import {Button} from "../button";
import styles from "./carousel.module.css";
import {uiText} from "../../locale";

export type CarouselApi = UseEmblaCarouselType[1];
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>;
export type CarouselOptions = UseCarouselParameters[0];
export type CarouselPlugin = UseCarouselParameters[1];

export type CarouselOrientation = "horizontal" | "vertical";

export type CarouselProps = ComponentProps<"div"> & {
	/** Options of Embla Carousel (`align`, `loop`, `dragFree`, `slidesToScroll`…). `axis` follows `orientation`. */
	opts?: CarouselOptions;
	/** Embla plugins, for example `Autoplay()`. */
	plugins?: CarouselPlugin;
	/** Direction of scrolling. Default `horizontal`; without it the `axis` option decides. */
	orientation?: CarouselOrientation;
	/** Receives the Embla API once the carousel is ready. */
	setApi?: (api: CarouselApi) => void;
};
export type CarouselContentProps = ComponentProps<"div">;
export type CarouselItemProps = ComponentProps<"div">;
export type CarouselPreviousProps = ComponentProps<typeof Button>;
export type CarouselNextProps = ComponentProps<typeof Button>;

type CarouselContextProps = {
	carouselRef: ReturnType<typeof useEmblaCarousel>[0];
	api: ReturnType<typeof useEmblaCarousel>[1];
	opts?: CarouselOptions;
	orientation: CarouselOrientation;
	direction: "ltr" | "rtl";
	scrollPrev: () => void;
	scrollNext: () => void;
	canScrollPrev: boolean;
	canScrollNext: boolean;
};

const CarouselContext = createContext<CarouselContextProps | null>(null);

/** The state of the nearest `<Carousel>`: the Embla API, the direction and whether it can scroll either way. */
function useCarousel() {
	const context = useContext(CarouselContext);
	if (!context) {
		throw new Error("useCarousel must be used within a <Carousel />");
	}
	return context;
}

/** True where the key press belongs to a text field inside a slide: arrows move its caret, not the carousel. */
function isEditable(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	return target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

/**
 * Reduced motion: the slides jump instead of gliding (Embla `duration: 0` is an instant scroll). Embla reads the
 * media query itself, so the carousel follows the user's setting while it is open. A consumer's own breakpoints win.
 */
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function Carousel({
	orientation: orientationProp,
	opts,
	setApi,
	plugins,
	className,
	children,
	dir,
	onKeyDownCapture,
	...props
}: CarouselProps) {
	const orientation: CarouselOrientation = orientationProp ?? (opts?.axis === "y" ? "vertical" : "horizontal");
	const inheritedDirection = useDirection();
	const direction: "ltr" | "rtl" = opts?.direction ?? (dir === "rtl" || dir === "ltr" ? dir : inheritedDirection);
	const [carouselRef, api] = useEmblaCarousel(
		{
			direction,
			...opts,
			axis: orientation === "horizontal" ? "x" : "y",
			breakpoints: {[reducedMotionQuery]: {duration: 0}, ...opts?.breakpoints},
		},
		plugins
	);
	const [canScrollPrev, setCanScrollPrev] = useState(false);
	const [canScrollNext, setCanScrollNext] = useState(false);

	const onSelect = useCallback((emblaApi: CarouselApi) => {
		if (!emblaApi) return;
		setCanScrollPrev(emblaApi.canScrollPrev());
		setCanScrollNext(emblaApi.canScrollNext());
	}, []);

	const scrollPrev = useCallback(() => {
		api?.scrollPrev();
	}, [api]);

	const scrollNext = useCallback(() => {
		api?.scrollNext();
	}, [api]);

	const handleKeyDown = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			onKeyDownCapture?.(event);
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			if (isEditable(event.target)) return;
			// Left and right follow the reading direction; in a vertical carousel up and down do as well.
			const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
			const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
			if (event.key === back || (orientation === "vertical" && event.key === "ArrowUp")) {
				event.preventDefault();
				scrollPrev();
			} else if (event.key === forward || (orientation === "vertical" && event.key === "ArrowDown")) {
				event.preventDefault();
				scrollNext();
			}
		},
		[direction, onKeyDownCapture, orientation, scrollNext, scrollPrev]
	);

	useEffect(() => {
		if (!api || !setApi) return;
		setApi(api);
	}, [api, setApi]);

	useEffect(() => {
		if (!api) return;
		onSelect(api);
		api.on("reInit", onSelect);
		api.on("select", onSelect);
		return () => {
			api.off("reInit", onSelect);
			api.off("select", onSelect);
		};
	}, [api, onSelect]);

	const value = useMemo<CarouselContextProps>(
		() => ({carouselRef, api, opts, orientation, direction, scrollPrev, scrollNext, canScrollPrev, canScrollNext}),
		[carouselRef, api, opts, orientation, direction, scrollPrev, scrollNext, canScrollPrev, canScrollNext]
	);

	return (
		<CarouselContext.Provider value={value}>
			<div
				role="region"
				aria-roledescription={uiText("карусель")}
				aria-label={uiText("Слайды")}
				data-slot="carousel"
				data-orientation={orientation}
				data-direction={direction}
				dir={dir}
				onKeyDownCapture={handleKeyDown}
				className={cn(styles.root, className)}
				{...props}
			>
				{children}
			</div>
		</CarouselContext.Provider>
	);
}

/**
 * The window onto the slides and the row (or column) that holds them. `className` goes to the inner flex container,
 * as in shadcn: a vertical carousel gives it a height (`h-[270px]`), the spacing between slides is its negative margin.
 */
function CarouselContent({className, ...props}: CarouselContentProps) {
	const {carouselRef, orientation} = useCarousel();
	return (
		<div ref={carouselRef} className={styles.viewport} data-slot="carousel-content">
			<div data-orientation={orientation} className={cn(styles.container, className)} {...props} />
		</div>
	);
}

/** One slide. It fills the window (`basis-full`); a class such as `basis-1/2` shows several slides at once. */
function CarouselItem({className, ...props}: CarouselItemProps) {
	const {orientation} = useCarousel();
	return (
		<div
			role="group"
			aria-roledescription={uiText("слайд")}
			data-slot="carousel-item"
			data-orientation={orientation}
			className={cn(styles.item, className)}
			{...props}
		/>
	);
}

/** Previous slide. Disabled at the start of a carousel that does not loop. Named «Предыдущий слайд» by default. */
function CarouselPrevious({
	className,
	variant = "outline",
	size = "icon-sm",
	onClick,
	...props
}: CarouselPreviousProps) {
	const {orientation, scrollPrev, canScrollPrev} = useCarousel();
	const Icon = orientation === "horizontal" ? ChevronLeftIcon : ChevronUpIcon;
	return (
		<Button
			data-slot="carousel-previous"
			data-orientation={orientation}
			variant={variant}
			size={size}
			aria-label={uiText("Предыдущий слайд")}
			className={cn(styles.nav, styles.previous, className)}
			disabled={!canScrollPrev}
			focusableWhenDisabled
			onClick={event => {
				onClick?.(event);
				if (!event.defaultPrevented) scrollPrev();
			}}
			{...props}
		>
			<Icon strokeWidth={1.5} aria-hidden="true" className={styles.icon} />
		</Button>
	);
}

/** Next slide. Disabled at the end of a carousel that does not loop. Named «Следующий слайд» by default. */
function CarouselNext({
	className,
	variant = "outline",
	size = "icon-sm",
	onClick,
	...props
}: CarouselNextProps) {
	const {orientation, scrollNext, canScrollNext} = useCarousel();
	const Icon = orientation === "horizontal" ? ChevronRightIcon : ChevronDownIcon;
	return (
		<Button
			data-slot="carousel-next"
			data-orientation={orientation}
			variant={variant}
			size={size}
			aria-label={uiText("Следующий слайд")}
			className={cn(styles.nav, styles.next, className)}
			disabled={!canScrollNext}
			focusableWhenDisabled
			onClick={event => {
				onClick?.(event);
				if (!event.defaultPrevented) scrollNext();
			}}
			{...props}
		>
			<Icon strokeWidth={1.5} aria-hidden="true" className={styles.icon} />
		</Button>
	);
}

export {Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, useCarousel};
