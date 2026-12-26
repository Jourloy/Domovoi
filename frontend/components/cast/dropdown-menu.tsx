import * as menu from "@jourloy/00/ui/dropdown-menu";
import {castItem, castLayer} from "./menu-layer";

export * from "@jourloy/00/ui/dropdown-menu";

export const DropdownMenuContent = castLayer(menu.DropdownMenuContent);
export const DropdownMenuSubContent = castLayer(menu.DropdownMenuSubContent);
export const DropdownMenuItem = castItem(menu.DropdownMenuItem);
export const DropdownMenuLinkItem = castItem(menu.DropdownMenuLinkItem);
export const DropdownMenuSubTrigger = castItem(menu.DropdownMenuSubTrigger);
export const DropdownMenuCheckboxItem = castItem(menu.DropdownMenuCheckboxItem);
export const DropdownMenuRadioItem = castItem(menu.DropdownMenuRadioItem);
