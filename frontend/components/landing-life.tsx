"use client";

import {useEffect, useRef} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";

/** What lives on the whole landing page: the agents look at the pointer and blink, the headings rise word by word. */
export function LandingLife() {
	const here = useRef<HTMLSpanElement>(null);
	const motion = useAtmosphereMotion();
	useEffect(() => {
		if (motion !== "run") return;
		const page = here.current!.parentElement!;
		const all = <T extends Element>(selector: string) => [...page.querySelectorAll<T>(selector)];

		let frame = 0;
		const look = ({clientX, clientY}: PointerEvent) => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				for (const soul of all<SVGElement>("[data-soul]")) {
					const box = soul.getBoundingClientRect();
					if (box.bottom < 0 || box.top > innerHeight || !box.width) continue;
					const x = clientX - box.left - box.width / 2;
					const y = clientY - box.top - box.height / 2;
					const eyes = soul.querySelector<SVGElement>("[data-eyes]")!;
					eyes.style.transform = `translateY(${Math.abs(y) < box.height * 0.8 ? 0 : Math.sign(y)}px)`;
					eyes.dataset.look = Math.abs(x) < box.width * 0.4 ? "ahead" : x < 0 ? "left" : "right";
				}
			});
		};
		window.addEventListener("pointermove", look, {passive: true});

		const blink = window.setInterval(() => {
			const souls = all("[data-soul]");
			const soul = souls[Math.floor(Math.random() * souls.length)];
			soul?.setAttribute("data-blink", "");
			window.setTimeout(() => soul?.removeAttribute("data-blink"), 130);
		}, 160);

		// A heading that is already on screen is not taken back.
		const observer = new IntersectionObserver(entries => {
			for (const {target, isIntersecting} of entries) if (isIntersecting) target.setAttribute("data-seen", "");
		});
		for (const title of all("[data-title]")) {
			if (title.getBoundingClientRect().top < innerHeight) title.setAttribute("data-seen", "");
			else observer.observe(title);
		}
		page.setAttribute("data-moving", "");
		return () => {
			window.removeEventListener("pointermove", look);
			cancelAnimationFrame(frame);
			window.clearInterval(blink);
			observer.disconnect();
			page.removeAttribute("data-moving");
		};
	}, [motion]);
	return <span ref={here} hidden />;
}
