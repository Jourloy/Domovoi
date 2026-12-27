import type {ComponentType, ReactNode} from "react";
import {AtmosphereCast, atmosphereCastProps} from "../../components/AtmosphereCast";
import styles from "../cast.module.css";

/** A menu lies outside the page, so it has a cast of its own (00.md section 20.17). */
export function castLayer<P extends {children?: ReactNode; className?: unknown}>(Content: ComponentType<P>) {
	return function MenuLayer({children, ...props}: P) {
		return (
			<Content {...(props as P)} className={`${styles.layer} ${typeof props.className === "string" ? props.className : ""}`}>
				<AtmosphereCast className={styles.menu}>{children}</AtmosphereCast>
			</Content>
		);
	};
}

/** A line of a menu fills with colour under the pointer and the focus. */
export function castItem<P extends object>(Item: ComponentType<P>) {
	return function MenuItem(props: P) {
		return <Item {...atmosphereCastProps(!("disabled" in props && props.disabled) && "hole", {plain: true, radius: 8, hover: "foil"})} {...props} />;
	};
}
