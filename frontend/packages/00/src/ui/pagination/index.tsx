/*
 * No "use client" here on purpose: the parts are plain markup and `useRender`, so a Server Component can render the
 * whole control, `render={<Link />}` included.
 */
export {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "./pagination";
export type {
	PaginationProps,
	PaginationContentProps,
	PaginationItemProps,
	PaginationLinkProps,
	PaginationPreviousProps,
	PaginationNextProps,
	PaginationEllipsisProps,
} from "./pagination";
