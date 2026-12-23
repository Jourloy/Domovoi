"use client";
import {cn} from "../../utils";
import {SidebarShell, type SidebarShellProps} from "../SidebarShell";
import {darkSidebarShellClassNames} from "../SidebarDarkTheme";
import styles from "./app-shell.module.css";
export type AtmosphereAppShellProps = SidebarShellProps;
/** Use inside AtmosphereTheme. Routing and content remain owned by the host. */
export function AtmosphereAppShell({
	classNames,
	className,
	mainClassName,
	...props
}: AtmosphereAppShellProps) {
	return (
		<SidebarShell
			{...props}
			className={cn(styles.root, className)}
			mainClassName={cn(styles.main, mainClassName)}
			classNames={{
				...darkSidebarShellClassNames,
				...classNames,
				dock: {...darkSidebarShellClassNames.dock, ...classNames?.dock},
				mobileNav: {...darkSidebarShellClassNames.mobileNav, ...classNames?.mobileNav},
			}}
		/>
	);
}
