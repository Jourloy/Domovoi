"use client";

import NextLink from "next/link";
import {usePathname as useNextPathname, useRouter as useNextRouter} from "next/navigation";
import {useMemo, type ComponentProps} from "react";
import {language} from "@/lib/language";
import {withLanguage, withoutLanguage} from "@/lib/language/list";

/* Addresses in the code have no language, `/w/acme/issues`: a link and the router add the language of the page. */

export function Link({href, ...props}: Omit<ComponentProps<typeof NextLink>, "href"> & {href: string}) {
	return <NextLink href={withLanguage(href, language())} {...props} />;
}

export function useRouter() {
	const router = useNextRouter();
	return useMemo(
		() => ({
			push: (href: string) => router.push(withLanguage(href, language())),
			replace: (href: string) => router.replace(withLanguage(href, language())),
		}),
		[router]
	);
}

/** The path without the language. */
export const usePathname = () => withoutLanguage(useNextPathname());
