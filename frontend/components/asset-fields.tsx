import {useId} from "react";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {count} from "@/lib/format";
import {assetList} from "@/lib/models";
import app from "./app.module.css";
import styles from "./videos.module.css";

export type AssetDraft = {assetCount: number; text: string};

/** How many models a set gets, and those the person names. */
export function AssetFields({value, disabled, onChange}: {value: AssetDraft; disabled: boolean; onChange: (value: AssetDraft) => void}) {
	const id = useId();
	const {remaining, error} = assetList(value.text, value.assetCount);
	return (
		<>
			<Field>
				<FieldLabel htmlFor={`${id}-count`}>Number of assets</FieldLabel>
				<NativeSelect
					id={`${id}-count`}
					value={value.assetCount}
					disabled={disabled}
					onChange={event => onChange({...value, assetCount: Number(event.target.value)})}
				>
					{Array.from({length: 12}, (_, index) => (
						<NativeSelectOption key={index} value={index + 1}>{index + 1}</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			<Field>
				<FieldLabel htmlFor={id}>Which assets you need</FieldLabel>
				<Textarea
					id={id}
					placeholder={"Dented copper kettle\nBlue enamel mug"}
					rows={4}
					value={value.text}
					disabled={disabled}
					onChange={event => onChange({...value, text: event.target.value})}
					aria-describedby={`${id}-hint`}
					aria-invalid={Boolean(error)}
				/>
				<p id={`${id}-hint`} className={app.muted}>One per line. You can leave this empty.</p>
			</Field>
			{error ? <FieldError>{error}</FieldError> : (
				<p className={styles.stepText} role="status">
					{remaining ? `The agent will come up with ${count(remaining, ["asset", "assets"])}.` : "You have listed every asset."}
				</p>
			)}
		</>
	);
}
