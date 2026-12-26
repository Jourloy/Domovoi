import type {ReactNode} from "react";
import styles from "./app.module.css";

/** The h1 of a working page with its context and main actions (00.md §13, the working screen). */
export function PageHeader({title, description, actions}: {title: ReactNode; description?: ReactNode; actions?: ReactNode}) {
	return (
		<header className={styles.header}>
			<div className={styles.headerText}>
				<h1 className={styles.h1}>{title}</h1>
				{description ? <p className={styles.lead}>{description}</p> : null}
			</div>
			{actions ? <div className={styles.headerActions}>{actions}</div> : null}
		</header>
	);
}
