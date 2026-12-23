/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./carousel`, which carries the
 * directive because they use hooks and context.
 */
export {Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, useCarousel} from "./carousel";
export type {
	CarouselApi,
	CarouselContentProps,
	CarouselItemProps,
	CarouselNextProps,
	CarouselOptions,
	CarouselOrientation,
	CarouselPlugin,
	CarouselPreviousProps,
	CarouselProps,
} from "./carousel";
