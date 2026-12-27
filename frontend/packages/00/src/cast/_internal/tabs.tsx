"use client";

import {createContext, useContext, useId} from "react";
import {atmosphereCastProps} from "../../components/AtmosphereCast";
import {TabsList as PlainList, TabsTrigger as PlainTrigger, type TabsListProps, type TabsTriggerProps} from "../../ui/tabs";
import styles from "../cast.module.css";

const Strip = createContext("");

export function TabsList({className, ...props}: Omit<TabsListProps, "className"> & {className?: string}) {
	return (
		<Strip.Provider value={useId()}>
			<PlainList {...props} className={`${styles.strip} ${className ?? ""}`} />
		</Strip.Provider>
	);
}

/** The colour of the open tab glides to the next one. */
export function TabsTrigger(props: TabsTriggerProps) {
	const strip = useContext(Strip);
	return (
		<PlainTrigger
			render={(button, {active}) => (
				<button {...button} className={`${button.className ?? ""} ${styles.tab}`} {...atmosphereCastProps(active && "foil", {name: strip, plain: true, radius: 8})} />
			)}
			{...props}
		/>
	);
}
