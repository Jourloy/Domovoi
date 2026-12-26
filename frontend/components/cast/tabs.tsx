"use client";

import {createContext, useContext, useId} from "react";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Tabs, TabsContent, TabsList as PlainList, TabsTrigger as PlainTrigger, type TabsListProps, type TabsTriggerProps} from "@jourloy/00/ui/tabs";

export {Tabs, TabsContent};

const Strip = createContext("");

export function TabsList(props: TabsListProps) {
	return (
		<Strip.Provider value={useId()}>
			<PlainList {...props} />
		</Strip.Provider>
	);
}

/** The colour of the open tab glides to the next one. */
export function TabsTrigger(props: TabsTriggerProps) {
	const strip = useContext(Strip);
	return (
		<PlainTrigger
			render={(button, {active}) => <button {...button} {...atmosphereCastProps(active && "foil", {name: strip, plain: true, radius: 8})} />}
			{...props}
		/>
	);
}
