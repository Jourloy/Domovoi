import * as menu from "@jourloy/00/ui/context-menu";
import {castItem, castLayer} from "./menu-layer";

export * from "@jourloy/00/ui/context-menu";

export const ContextMenuContent = castLayer(menu.ContextMenuContent);
export const ContextMenuSubContent = castLayer(menu.ContextMenuSubContent);
export const ContextMenuItem = castItem(menu.ContextMenuItem);
export const ContextMenuSubTrigger = castItem(menu.ContextMenuSubTrigger);
export const ContextMenuCheckboxItem = castItem(menu.ContextMenuCheckboxItem);
export const ContextMenuRadioItem = castItem(menu.ContextMenuRadioItem);
