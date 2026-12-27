import {useId} from "react";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {SelectBox} from "@/components/cast/select";
import {Textarea} from "@jourloy/00/ui/textarea";
import {t} from "@/lib/language";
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
				<FieldLabel htmlFor={`${id}-count`}>{t("Number of assets")}</FieldLabel>
				<SelectBox
					id={`${id}-count`}
					value={value.assetCount}
					disabled={disabled}
					onChange={next => onChange({...value, assetCount: next})}
					options={Array.from({length: 12}, (_, index) => ({value: index + 1, label: String(index + 1)}))}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={id}>{t("Which assets you need")}</FieldLabel>
				<Textarea
					id={id}
					placeholder={t("Dented copper kettle\nBlue enamel mug")}
					rows={4}
					value={value.text}
					disabled={disabled}
					onChange={event => onChange({...value, text: event.target.value})}
					aria-describedby={`${id}-hint`}
					aria-invalid={Boolean(error)}
				/>
				<p id={`${id}-hint`} className={app.muted}>{t("One per line. You can leave this empty.")}</p>
			</Field>
			{error ? <FieldError>{error}</FieldError> : (
				<p className={styles.stepText} role="status">
					{remaining ? t("The agent will come up with {n} asset.|The agent will come up with {n} assets.", {n: remaining}) : t("You have listed every asset.")}
				</p>
			)}
		</>
	);
}
