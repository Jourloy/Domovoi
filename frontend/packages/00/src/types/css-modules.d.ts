// Ambient module declaration for CSS Modules imported by package components
// (e.g. `SidebarInkTheme`). Every Next.js app already ships an equivalent
// declaration via its generated `next-env.d.ts`, so this file only matters
// for `packages/00`'s own standalone `tsc --noEmit` (its `check-types`
// script has no Next tsconfig to inherit this from).
declare module "*.module.css" {
	const classes: {readonly [className: string]: string};
	export default classes;
}
