import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {DialogContent as Plain, type DialogContentProps} from "@jourloy/00/ui/dialog";
import {OnFoil} from "./button";
import styles from "./cast.module.css";

export * from "@jourloy/00/ui/dialog";

/** A dialog lies outside the page, so its figures have a cast of their own. The window itself stays square (00.md §20.17). */
export function DialogContent({className, children, ...props}: Omit<DialogContentProps, "className"> & {className?: string}) {
	return (
		<Plain className={`${styles.layer} ${className ?? ""}`} {...props}>
			<OnFoil value={false}>
				<AtmosphereCast className={styles.dialog}>{children}</AtmosphereCast>
			</OnFoil>
		</Plain>
	);
}
