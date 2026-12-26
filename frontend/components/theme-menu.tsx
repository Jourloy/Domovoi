"use client";

import {MonitorIcon, MoonIcon, SunIcon, SunMoonIcon} from "lucide-react";
import {useTheme} from "next-themes";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
	type DropdownMenuTriggerProps,
} from "@/components/cast/dropdown-menu";
import {t} from "@/lib/language";

export const modes = [
	{value: "system", get label() { return t("System"); }, Icon: MonitorIcon},
	{value: "light", get label() { return t("Light##theme"); }, Icon: SunIcon},
	{value: "dark", get label() { return t("Dark"); }, Icon: MoonIcon},
];

export function ThemeMenu({children, ...trigger}: DropdownMenuTriggerProps) {
	const {theme, setTheme} = useTheme();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger {...trigger} aria-label={t("Theme")} title={t("Theme")}>
				<SunMoonIcon size={18} aria-hidden="true" />
				{children}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuRadioGroup aria-label={t("Theme")} value={theme} onValueChange={setTheme}>
					{modes.map(({value, label, Icon}) => (
						<DropdownMenuRadioItem key={value} value={value} closeOnClick>
							<Icon aria-hidden="true" />
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
