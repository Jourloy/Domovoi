import * as menu from "../ui/context-menu";
import {castItem, castLayer} from "./_internal/menu-layer";

export * from "../ui/context-menu";

export const ContextMenuContent = castLayer(menu.ContextMenuContent);
export const ContextMenuSubContent = castLayer(menu.ContextMenuSubContent);
export const ContextMenuItem = castItem(menu.ContextMenuItem);
export const ContextMenuSubTrigger = castItem(menu.ContextMenuSubTrigger);
export const ContextMenuCheckboxItem = castItem(menu.ContextMenuCheckboxItem);
export const ContextMenuRadioItem = castItem(menu.ContextMenuRadioItem);
