import {Fragment, type CSSProperties} from "react";
import styles from "./landing.module.css";

/** A heading of a section: its words rise one after another when the reader comes to it (landing-life.tsx). */
export function Title({id, children}: {id: string; children: string}) {
	return (
		<h2 className={styles.title} id={id} data-title="">
			{children.split(" ").map((word, index) => (
				<Fragment key={index}>
					{index ? " " : null}
					<span style={{"--word": index} as CSSProperties}>{word}</span>
				</Fragment>
			))}
		</h2>
	);
}

export function Head({id, title, lead}: {id: string; title: string; lead: string}) {
	return (
		<div className={styles.head}>
			<Title id={id}>{title}</Title>
			<p className={styles.lead}>{lead}</p>
		</div>
	);
}
