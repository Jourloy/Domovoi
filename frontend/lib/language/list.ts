/* The languages of the site. Every page has the language first in its address: /en/login, /pt-BR/w/acme/issues. */

/** By the code in the address: how the language calls itself, and the locale of its dates and numbers. */
export const languages = {
	en: {name: "English", locale: "en-US"},
	ru: {name: "Русский", locale: "ru"},
	es: {name: "Español", locale: "es"},
	"pt-BR": {name: "Português (Brasil)", locale: "pt-BR"},
	zh: {name: "简体中文", locale: "zh-CN"},
	de: {name: "Deutsch", locale: "de"},
	fr: {name: "Français", locale: "fr"},
} as const;
export type Language = keyof typeof languages;
export const languageCodes = Object.keys(languages) as Language[];

/** The language of the last page a person has opened, for links without one. The proxy sets and reads it. */
export const LANGUAGE_COOKIE = "domovoi_language";

export const isLanguage = (value: string | undefined): value is Language => value !== undefined && Object.hasOwn(languages, value);

/** The language an address begins with: `/de/login` is `de`, `/login` has none. */
export function languageOf(path: string): Language | null {
	const first = path.split(/[/?#]/)[1];
	return isLanguage(first) ? first : null;
}

export function withoutLanguage(path: string): string {
	const language = languageOf(path);
	if (!language) return path;
	const rest = path.slice(language.length + 1);
	return rest.startsWith("/") ? rest : `/${rest}`;
}

/** Paths of the site get the language, other addresses stay as they are. */
export function withLanguage(path: string, language: Language): string {
	if (!path.startsWith("/") || path.startsWith("//") || languageOf(path)) return path;
	return `/${language}${path.replace(/^\/(?=$|[?#])/, "")}`;
}

/** What to show to someone who came without a language: the language they read last, then those of the browser. */
export function preferredLanguage(last: string | undefined, accepted: string | null): Language {
	if (isLanguage(last)) return last;
	const wanted = (accepted ?? "")
		.split(",")
		.map(part => {
			const [tag, ...parameters] = part.trim().toLowerCase().split(";");
			const quality = parameters.map(item => /^\s*q=([\d.]+)$/.exec(item)?.[1]).find(Boolean);
			return {tag, quality: quality === undefined ? 1 : Number(quality)};
		})
		.filter(item => item.tag && item.quality > 0)
		.sort((a, b) => b.quality - a.quality);
	for (const {tag} of wanted) {
		const found = languageCodes.find(code => code.toLowerCase().split("-")[0] === tag.split("-")[0]);
		if (found) return found;
	}
	return "en";
}
