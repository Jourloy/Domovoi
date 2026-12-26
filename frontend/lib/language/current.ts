import {createContext, use} from "react";
import {setLocaleSource} from "@jourloy/00/locale";
import type {Language} from "./list";
import type {Dictionary} from "./translate";

/* The language of the page in client components. A server component has its own: current.server.ts. */

const dictionaries = new Map<Language, Dictionary>();
let page: Language = "en";

export const LanguageContext = createContext<Language>("en");

/** In the browser a page has one language: another one is another address, opened anew. */
export function speak(language: Language, dictionary: Dictionary) {
	dictionaries.set(language, dictionary);
	if (typeof window !== "undefined") page = language;
}

/** The server draws pages of all the languages at once, so there it comes from the page being drawn. */
export function currentLanguage(): Language {
	if (typeof window !== "undefined" || !process.env.NEXT_RUNTIME) return page;
	// Not a hook: a context may be read under a condition and in a function called while drawing.
	// eslint-disable-next-line react-hooks/rules-of-hooks
	return use(LanguageContext);
}

/* The texts and dates inside the components of 00. */
setLocaleSource(currentLanguage);

export const dictionaryOf = (language: Language) => dictionaries.get(language);
