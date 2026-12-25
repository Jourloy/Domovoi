"use client";

import dynamic from "next/dynamic";
import type {ReactNode} from "react";
import type {Language} from "@/lib/language/list";

/* Loaded apart, so a page gets the dictionary of its own language only. */
const speakers = {
	en: dynamic(() => import("./en")),
	ru: dynamic(() => import("./ru")),
	es: dynamic(() => import("./es")),
	"pt-BR": dynamic(() => import("./pt-BR")),
	zh: dynamic(() => import("./zh")),
	de: dynamic(() => import("./de")),
	fr: dynamic(() => import("./fr")),
} satisfies Record<Language, unknown>;

/** Everything inside speaks the language: nothing there is drawn before the dictionary has come. */
export function Speaker({language, children}: {language: Language; children: ReactNode}) {
	const Dictionary = speakers[language];
	return <Dictionary>{children}</Dictionary>;
}
