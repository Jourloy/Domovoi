/*
 * No "use client" here on purpose: the parts are plain markup and `useRender`, so a Server Component can render the
 * whole path, `render={<Link />}` included.
 */
export {
	Breadcrumb,
	BreadcrumbList,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbPage,
	BreadcrumbSeparator,
	BreadcrumbEllipsis,
} from "./breadcrumb";
export type {
	BreadcrumbProps,
	BreadcrumbListProps,
	BreadcrumbItemProps,
	BreadcrumbLinkProps,
	BreadcrumbPageProps,
	BreadcrumbSeparatorProps,
	BreadcrumbEllipsisProps,
} from "./breadcrumb";
