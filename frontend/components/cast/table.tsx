import {AtmosphereCast, atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Table as Plain, type TableProps} from "@jourloy/00/ui/table";
import styles from "./cast.module.css";

export * from "@jourloy/00/ui/table";

/** The whole table is one figure (00.md §20.17); it scrolls sideways inside it, so what stands in the cells has a cast of its own. */
export function Table(props: TableProps) {
	return (
		<div {...atmosphereCastProps("paper", {radius: 12})} className={styles.table}>
			<AtmosphereCast className={styles.scroll}>
				<Plain {...props} />
			</AtmosphereCast>
		</div>
	);
}
