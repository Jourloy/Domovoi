"use client";
import {useEffect, useRef} from "react";

/**
 * The scrollspy of `AtmosphereFrameNav`, as a client island with no markup of its own: the navigation stays a plain
 * server-renderable list (so an app can hand it Next `Link` from a Server Component) and this component only moves
 * `aria-current` between the links of the navigation (the `[data-slot="frame-nav"]` root, a `nav` or a plain `div`) it sits in. The attribute is set on the DOM, not through React state, so the
 * list is never re-rendered while the page scrolls.
 *
 * The active item is the section whose top has passed the line at 30% of the window height; above the first one, the first one;
 * at the bottom of the page, the last one. An IntersectionObserver over the sections is the trigger (a section crossing the
 * top 30% of the window), a click sets the item at once, a scroll listener only watches for the bottom of the page.
 */
export function AtmosphereFrameNavSpy({signature}: {signature: string}) {
	const marker = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const nav = marker.current?.closest<HTMLElement>('[data-slot="frame-nav"]');
		if (!nav) return;
		const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>("a[data-frame-nav-link]"));
		const pairs = links
			.flatMap(link => {
				const hash = link.getAttribute("href") ?? "";
				if (!hash.startsWith("#") || hash.length < 2) return [];
				const element = document.getElementById(decodeURIComponent(hash.slice(1)));
				return element ? [{link, element}] : [];
			})
			.sort((a, b) => (a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
		if (!pairs.length) return;
		const show = (active: HTMLAnchorElement | undefined) => {
			for (const link of links) {
				if (link === active) link.setAttribute("aria-current", "location");
				else link.removeAttribute("aria-current");
			}
		};
		const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
		const update = () => {
			const line = window.innerHeight * 0.3 + 1;
			let active = pairs[0]!.link;
			for (const pair of pairs) if (pair.element.getBoundingClientRect().top <= line) active = pair.link;
			if (atBottom()) active = pairs[pairs.length - 1]!.link;
			show(active);
		};
		update();
		let wasAtBottom = atBottom();
		const onScroll = () => {
			const now = atBottom();
			if (now !== wasAtBottom) {
				wasAtBottom = now;
				update();
			}
		};
		const onClick = (event: MouseEvent) => {
			const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[data-frame-nav-link]");
			if (link && pairs.some(pair => pair.link === link)) show(link);
		};
		const observer =
			typeof IntersectionObserver === "undefined"
				? undefined
				: new IntersectionObserver(update, {rootMargin: "0px 0px -70% 0px", threshold: 0});
		if (observer) for (const pair of pairs) observer.observe(pair.element);
		window.addEventListener("resize", update);
		window.addEventListener("scroll", onScroll, {passive: true});
		nav.addEventListener("click", onClick);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", update);
			window.removeEventListener("scroll", onScroll);
			nav.removeEventListener("click", onClick);
		};
	}, [signature]);
	return <span hidden ref={marker} />;
}
