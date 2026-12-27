"use client";

import {useId, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Select, SelectBox, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/cast/select";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Switch} from "@jourloy/00/ui/switch";
import type {Article, ArticleBrief, ArticleSettings} from "@/lib/api";
import {languageCodes, languageName} from "@/lib/analytics";
import {readingTimes} from "@/lib/articles";
import {language, t} from "@/lib/language";
import {fromLocalInput, toLocalInput} from "@/lib/videos";
import app from "./app.module.css";
import styles from "./articles.module.css";

/** What a new article starts with: the settings of the last one, whose date has nothing to do with it. */
export function settingsLike(last?: ArticleBrief): ArticleSettings {
	return {
		minutes: last?.minutes ?? 10,
		language: last?.language ?? language().split("-")[0],
		languages: last?.languages ?? [],
		reviewPlan: last?.reviewPlan ?? true,
		publishAt: null,
	};
}

/** How long, in which languages and when: everything about an article that is not its topic. */
export function ArticleFields({value, written = false, onChange}: {
	value: ArticleSettings;
	/** There is a text already, so its language stays. */
	written?: boolean;
	onChange: (value: ArticleSettings) => void;
}) {
	const id = useId();
	const times = readingTimes.includes(value.minutes) ? readingTimes : [...readingTimes, value.minutes].sort((a, b) => a - b);
	const others = languageCodes.filter(code => code !== value.language).map(code => ({value: code, label: languageName(code)}));
	return (
		<div className={styles.fields}>
			<Field>
				<FieldLabel htmlFor={`${id}-minutes`}>{t("Reading time")}</FieldLabel>
				<SelectBox
					id={`${id}-minutes`}
					value={value.minutes}
					onChange={minutes => onChange({...value, minutes})}
					options={times.map(minutes => ({value: minutes, label: minutes === 60 ? t("1 hour") : t("{minutes}\u00a0min", {minutes})}))}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-language`}>{t("Write in")}</FieldLabel>
				<SelectBox
					id={`${id}-language`}
					value={value.language}
					disabled={written}
					onChange={next => onChange({...value, language: next, languages: value.languages.filter(code => code !== next)})}
					options={languageCodes.map(code => ({value: code, label: languageName(code)}))}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-languages`}>{t("Translate into")}</FieldLabel>
				<Select multiple items={others} value={value.languages} onValueChange={languages => onChange({...value, languages})}>
					<SelectTrigger id={`${id}-languages`}>
						<SelectValue placeholder={t("No translations")} />
					</SelectTrigger>
					<SelectContent alignItemWithTrigger={false} className={styles.options}>
						{others.map(item => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-publish`}>{t("Publish on")}</FieldLabel>
				<Input
					id={`${id}-publish`}
					type="datetime-local"
					value={toLocalInput(value.publishAt)}
					onChange={event => onChange({...value, publishAt: fromLocalInput(event.target.value)})}
				/>
				<FieldDescription>{t("Leave empty to decide once the article is ready. Nothing goes out before you accept it.")}</FieldDescription>
			</Field>
			<label className={styles.check}>
				<Switch checked={value.reviewPlan} onCheckedChange={reviewPlan => onChange({...value, reviewPlan})} />
				{t("Show me the outline before the text is written")}
			</label>
		</div>
	);
}

export function ArticleSettingsDialog({article, onSave, onClose}: {
	article: Article;
	onSave: (settings: ArticleSettings) => Promise<boolean>;
	onClose: () => void;
}) {
	const {minutes, language: own, languages, reviewPlan, publishAt} = article;
	const [value, setValue] = useState<ArticleSettings>({minutes, language: own, languages, reviewPlan, publishAt});
	const [busy, setBusy] = useState(false);
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<form
					className={app.createForm}
					noValidate
					onSubmit={event => {
						event.preventDefault();
						setBusy(true);
						void onSave(value).then(saved => (saved ? onClose() : setBusy(false)));
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("Article settings")}</DialogTitle>
						<DialogDescription>{t("They apply from the next stage on. A language you add after accepting the article is translated right away.")}</DialogDescription>
					</DialogHeader>
					<ArticleFields value={value} written={!["idea", "research", "plan", "plan_review"].includes(article.stage)} onChange={setValue} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
