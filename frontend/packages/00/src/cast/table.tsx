import {AtmosphereCast, atmosphereCastProps} from "../components/AtmosphereCast";
import {Table as Plain, type TableProps} from "../ui/table";
import styles from "./cast.module.css";

export * from "../ui/table";

/** The whole table is one figure (00.md section 20.17); it scrolls sideways inside it, so what stands in the cells has a cast of its own. */
export function Table(props: TableProps) {
	return (
		<div {...atmosphereCastProps("paper", {radius: 12})} className={styles.table}>
			<AtmosphereCast className={styles.scroll}>
				<Plain {...props} />
			</AtmosphereCast>
		</div>
	);
}
