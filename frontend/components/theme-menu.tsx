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
} from "@jourloy/00/ui/dropdown-menu";

const modes = [
	{value: "system", label: "System", Icon: MonitorIcon},
	{value: "light", label: "Light", Icon: SunIcon},
	{value: "dark", label: "Dark", Icon: MoonIcon},
];

export function ThemeMenu({children, ...trigger}: DropdownMenuTriggerProps) {
	const {theme, setTheme} = useTheme();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger {...trigger} aria-label="Theme" title="Theme">
				<SunMoonIcon size={18} aria-hidden="true" />
				{children}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuRadioGroup aria-label="Theme" value={theme} onValueChange={setTheme}>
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
