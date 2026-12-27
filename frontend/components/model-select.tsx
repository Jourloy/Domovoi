"use client";

import {SelectBox} from "@/components/cast/select";
import {t} from "@/lib/language";

/** What an agent runs on here: the models its program on the computer offers, or the one it is set to. */
export function ModelSelect({
	models,
	name,
	value,
	onChange,
}: {
	models: string[];
	name: string;
	value: string;
	onChange: (model: string) => void;
}) {
	// What is chosen stays in the list even if the computer does not offer it any more.
	const options = value && !models.includes(value) ? [value, ...models] : models;
	if (!options.length) return null;
	return (
		<SelectBox
			aria-label={t("{name}, AI model", {name})}
			value={value}
			onChange={onChange}
			options={[
				{value: "", label: t("AI model from settings")},
				...options.map(model => ({value: model, label: model})),
			]}
		/>
	);
}
