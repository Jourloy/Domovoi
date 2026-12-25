"use client";

import type {ReactNode} from "react";
import {LanguageContext, speak} from "@/lib/language/current";
import type {Language} from "@/lib/language/list";
import type {Dictionary} from "@/lib/language/translate";

/** Each language is a component of its own, so a page loads only the dictionary it speaks. */
export function speaker(language: Language, dictionary: Dictionary) {
	speak(language, dictionary);
	return function Speaker({children}: {children: ReactNode}) {
		return <LanguageContext value={language}>{children}</LanguageContext>;
	};
}
