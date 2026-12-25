"use client";

import {useId, useState} from "react";
import {FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import type {AutoAccept, Skill} from "@/lib/api";
import {t} from "@/lib/language";
import videos from "./videos.module.css";

/** What a rule starts with. */
const THRESHOLD = 9;

/** Who accepts what a role makes for 3D models: a person, nobody, or the scores of the checker. */
export function Acceptance({
	skill,
	checked,
	value,
	onChange,
}: {
	skill: Skill;
	/** The team has somebody to give scores. */
	checked: boolean;
	value: AutoAccept | null;
	/** `undefined`: what is typed is no threshold. */
	onChange: (value: AutoAccept | null | undefined) => void;
}) {
	const id = useId();
	const [rule, setRule] = useState<AutoAccept["rule"] | "me">(value?.rule ?? "me");
	const [text, setText] = useState(String(value?.threshold ?? THRESHOLD));
	const scored = rule === "average" || rule === "minimum";
	const change = (nextRule: typeof rule, nextText: string) => {
		setRule(nextRule);
		setText(nextText);
		if (nextRule === "me") return onChange(null);
		if (nextRule === "always") return onChange({rule: nextRule, threshold: null});
		const threshold = Math.round(Number(nextText.trim().replace(",", ".")) * 10) / 10;
		onChange(threshold > 0 && threshold <= 10 ? {rule: nextRule, threshold} : undefined);
	};
	const wrong = scored && !(Number(text.trim().replace(",", ".")) >= 0.05 && Number(text.trim().replace(",", ".")) < 10.05);
	return (
		<div className={videos.autoAccept}>
			<FieldLabel htmlFor={id}>{t("Who accepts its work on 3D models")}</FieldLabel>
			<div className={videos.autoBar}>
				<NativeSelect id={id} value={rule} onChange={event => change(event.target.value as typeof rule, text)}>
					<NativeSelectOption value="me">{t("You")}</NativeSelectOption>
					{skill === "modeller" ? (
						<>
							<NativeSelectOption value="average" disabled={!checked}>{t("The checker, by the average score")}</NativeSelectOption>
							<NativeSelectOption value="minimum" disabled={!checked}>{t("The checker, by every score")}</NativeSelectOption>
						</>
					) : null}
					<NativeSelectOption value="always">{t("Nobody, it goes on at once")}</NativeSelectOption>
				</NativeSelect>
				{scored ? (
					<Input
						className={videos.threshold}
						aria-label={t("Threshold")}
						inputMode="decimal"
						value={text}
						aria-invalid={wrong || undefined}
						onChange={event => change(rule, event.target.value)}
					/>
				) : null}
			</div>
			{wrong ? (
				<FieldError>{t("Enter a threshold from 0.1 to 10.")}</FieldError>
			) : scored && !checked ? (
				<FieldError>{t("Nobody in the team gives scores, so you accept everything. Add a checker.")}</FieldError>
			) : (
				<FieldDescription>
					{rule === "me"
						? t("The work waits for you, and you accept it or say what to change.")
						: scored
							? t("If the scores reach the threshold, the model is saved in the project at once. If not, it goes back, and after two returns you decide.")
							: t("You can still take the acceptance back on the page of the model.")}
				</FieldDescription>
			)}
		</div>
	);
}
