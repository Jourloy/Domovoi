import type {ReactNode} from "react";
import {sheet} from "@/components/cast/figures";
import app from "./app.module.css";
import own from "./settings.module.css";

/** One subject on a page of the settings: a calm figure. Empty, it is not there. */
export function Panel({
	title,
	note,
	action,
	children,
}: {
	title?: ReactNode;
	note?: ReactNode;
	/** What can be done with all of it, next to the title. */
	action?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<section {...sheet} className={own.panel}>
			{title ? (
				<div className={own.panelHead}>
					<h3 className={app.h3}>{title}</h3>
					{action}
				</div>
			) : null}
			{note ? <p className={app.muted}>{note}</p> : null}
			{children}
		</section>
	);
}

/** Figures of the same kind, such as agents or computers, under a title of their own. */
export function Shelf({title, note, action, children}: {title: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode}) {
	return (
		<section className={own.shelf}>
			<div className={own.shelfHead}>
				<div className={own.panelHead}>
					<h3 className={app.h3}>{title}</h3>
					{action}
				</div>
				{note ? <p className={app.muted}>{note}</p> : null}
			</div>
			{children}
		</section>
	);
}
