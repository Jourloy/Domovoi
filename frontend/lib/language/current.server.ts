import {cache} from "react";
import de from "@/locales/de.json";
import es from "@/locales/es.json";
import fr from "@/locales/fr.json";
import ptBR from "@/locales/pt-BR.json";
import ru from "@/locales/ru.json";
import zh from "@/locales/zh.json";
import type {Language} from "./list";
import type {Dictionary} from "./translate";

/* The language of the page in server components: one request, one language. */

const dictionaries: Partial<Record<Language, Dictionary>> = {ru, es, "pt-BR": ptBR, zh, de, fr};
const request = cache((): {language: Language} => ({language: "en"}));

/** Every layout and page of the server calls it first: they are drawn in no particular order. */
export function speakOnServer(language: Language) {
	request().language = language;
}

export const currentLanguage = () => request().language;
export const dictionaryOf = (language: Language) => dictionaries[language];
