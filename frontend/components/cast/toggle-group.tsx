"use client";

import {createContext, useContext, useId} from "react";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {
	ToggleGroup as PlainGroup,
	ToggleGroupItem as PlainItem,
	type ToggleGroupItemProps,
	type ToggleGroupProps,
} from "@jourloy/00/ui/toggle-group";
import styles from "./cast.module.css";

/** The name of the colour that glides between the choices. With several on at once each has its own. */
const Choice = createContext<string | undefined>(undefined);

export function ToggleGroup<Value extends string = string>({className, multiple, ...props}: Omit<ToggleGroupProps<Value>, "className"> & {className?: string}) {
	const name = useId();
	return (
		<Choice.Provider value={multiple ? undefined : name}>
			<PlainGroup
				multiple={multiple}
				spacing={1}
				{...props}
				{...atmosphereCastProps("paper", {radius: 12})}
				variant="default"
				className={`${styles.choices} ${className ?? ""}`}
			/>
		</Choice.Provider>
	);
}

export function ToggleGroupItem<Value extends string = string>(props: ToggleGroupItemProps<Value>) {
	const name = useContext(Choice);
	return (
		<PlainItem
			render={(button, {pressed}) => <button {...button} {...atmosphereCastProps(pressed && "foil", {name, plain: true, radius: 8})} />}
			{...props}
		/>
	);
}
