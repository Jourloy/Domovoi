"use client";

import {LanguagesIcon} from "lucide-react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
	type DropdownMenuTriggerProps,
} from "@/components/cast/dropdown-menu";
import {language, t} from "@/lib/language";
import {languageCodes, languages, withLanguage, withoutLanguage, type Language} from "@/lib/language/list";

/** Opens the same page in another language. The page loads anew: its language does not change while it is open. */
export const read = (chosen: Language) => {
	const {pathname, search, hash} = window.location;
	window.location.assign(withLanguage(withoutLanguage(pathname), chosen) + search + hash);
};

export function LanguageMenu({children, ...trigger}: DropdownMenuTriggerProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger {...trigger} aria-label={t("Language")} title={t("Language")}>
				<LanguagesIcon size={18} aria-hidden="true" />
				{children}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuRadioGroup aria-label={t("Language")} value={language()} onValueChange={read}>
					{languageCodes.map(code => (
						<DropdownMenuRadioItem key={code} value={code} lang={code} closeOnClick>
							{languages[code].name}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
