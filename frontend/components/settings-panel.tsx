import type {ReactNode} from "react";
import {atmosphereDropProps, type AtmosphereDropTone} from "@jourloy/00/components";
import app from "./app.module.css";
import own from "./settings.module.css";

/** One subject on a page of the settings: a drop that runs together with the next one. Empty, it is not there. */
export function Panel({
	title,
	note,
	action,
	tone,
	children,
}: {
	title?: ReactNode;
	note?: ReactNode;
	/** What can be done with all of it, next to the title. */
	action?: ReactNode;
	tone?: AtmosphereDropTone;
	children?: ReactNode;
}) {
	return (
		<section {...atmosphereDropProps(tone)} className={own.panel}>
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

/** Drops of the same kind, such as agents or computers, under a title of their own. */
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
