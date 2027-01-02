"use client";

import {useId} from "react";
import {SelectBox} from "@jourloy/00/cast/select";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import type {Project} from "@/lib/api";
import {t} from "@/lib/language";
import {LabelMark} from "./label";
import own from "./settings.module.css";

/** What an assistant sees and may do there: chosen when it connects and in the settings. */
export function AssistantAccess({
	projects,
	chosen,
	onChosen,
	readOnly,
	onReadOnly,
	disabled,
}: {
	projects: Project[];
	chosen: string[];
	onChosen: (ids: string[]) => void;
	readOnly: boolean;
	/** Without it the assistant itself has asked only to read. */
	onReadOnly?: (value: boolean) => void;
	disabled?: boolean;
}) {
	const id = useId();
	return (
		<>
			{projects.length ? (
				<fieldset className={own.checks} disabled={disabled}>
					<legend>{t("Projects")}</legend>
					{[...projects].sort((a, b) => a.name.localeCompare(b.name, "en")).map(project => (
						<label key={project.id} className={own.check} htmlFor={`${id}-${project.id}`}>
							<Checkbox
								id={`${id}-${project.id}`}
								checked={chosen.includes(project.id)}
								disabled={disabled}
								onCheckedChange={value => onChosen(value === true ? [...chosen, project.id] : chosen.filter(item => item !== project.id))}
							/>
							<LabelMark color={project.color} icon={project.icon} />
							{project.name}
						</label>
					))}
				</fieldset>
			) : null}
			<Field>
				<FieldLabel htmlFor={`${id}-access`}>{t("Access")}</FieldLabel>
				<SelectBox
					id={`${id}-access`}
					value={readOnly ? "read" : "write"}
					disabled={disabled || !onReadOnly}
					onChange={value => onReadOnly?.(value === "read")}
					options={[
						{value: "write", label: t("Read and change")},
						{value: "read", label: t("Only read")},
					]}
				/>
				<FieldDescription>
					{readOnly
						? t("It looks at issues, articles, contacts and everything else in these projects, and changes nothing.")
						: t("It also writes issues, comments, articles and posts, keeps contacts and correspondence, leads deals, and can delete issues, deals, letters and contacts. Articles and posts still wait for you to accept them.")}
				</FieldDescription>
			</Field>
		</>
	);
}
