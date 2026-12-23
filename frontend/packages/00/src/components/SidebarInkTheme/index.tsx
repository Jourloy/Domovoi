import type {
	SidebarDockClassNames,
	SidebarMobileNavClassNames,
	SidebarShellClassNames,
} from "../sidebar-navigation";
import styles from "./ink-plate.module.css";

/**
 * Опциональный пресет `classNames` для `SidebarDock` — «чернильная плита».
 * Красит только меню (dock): фон/бордеры/шрифты страницы остаются за
 * приложением. Не меняет DOM/дефолтные class strings `SidebarDock` — это
 * набор class strings, который приложение подключает через свой
 * `classNames`/`classNames.dock` проп.
 */
export const inkSidebarDockClassNames: SidebarDockClassNames = {
	root: styles.dockRoot,
	watermark: styles.dockWatermark,
	brand: styles.dockBrand,
	sigil: styles.dockSigil,
	toggle: styles.dockToggle,
	section: styles.dockSection,
	record: styles.dockRecord,
	recordTitle: styles.dockRecordTitle,
	recordItems: styles.dockRecordItems,
	recordLink: styles.dockRecordLink,
	flyout: styles.dockFlyout,
	flyoutTitle: styles.dockFlyoutTitle,
	flyoutDescription: styles.dockFlyoutDescription,
	divider: styles.dockDivider,
	footer: styles.dockFooter,
	utility: styles.dockUtility,
};

/**
 * Тот же пресет для `SidebarMobileNav` (нижний таб-бар на мобильных).
 */
export const inkSidebarMobileNavClassNames: SidebarMobileNavClassNames = {
	root: styles.mobileNavRoot,
	item: styles.mobileNavItem,
	activeItem: styles.mobileNavItemActive,
};

/**
 * Готовый `classNames` для `SidebarShell`: красит `dock` и `mobileNav`,
 * не трогает `root`/`main`/`content` — эти слоты остаются за приложением
 * (страничная тема/лейаут, не часть меню).
 */
export const inkSidebarShellClassNames: SidebarShellClassNames = {
	dock: inkSidebarDockClassNames,
	mobileNav: inkSidebarMobileNavClassNames,
};
