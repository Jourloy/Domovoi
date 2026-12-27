"use client";

import {useId, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Select, SelectBox, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/cast/select";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Switch} from "@jourloy/00/ui/switch";
import type {Article, ArticleBrief, ArticleSettings, PictureWay, TeamRole} from "@/lib/api";
import {languageCodes, languageName} from "@/lib/analytics";
import {readingTimes} from "@/lib/articles";
import {language, t} from "@/lib/language";
import {skilled} from "@/lib/roles";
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
		showSources: last?.showSources ?? true,
		pictures: last?.pictures ?? [],
		publishAt: null,
	};
}

/** How long, in which languages and when: everything about an article that is not its topic. */
export function ArticleFields({value, team, written = false, onChange}: {
	value: ArticleSettings;
	team: TeamRole[] | null;
	/** There is a text already, so its language stays. */
	written?: boolean;
	onChange: (value: ArticleSettings) => void;
}) {
	const id = useId();
	const times = readingTimes.includes(value.minutes) ? readingTimes : [...readingTimes, value.minutes].sort((a, b) => a - b);
	const artist = team ? Boolean(skilled(team, "artist")) : true;
	const {pictures} = value;
	const ways: {way: PictureWay; name: string}[] = [
		{way: "drawn", name: t("Drawn by the artist")},
		{way: "found", name: t("Taken from sites with free pictures, with the author named")},
	];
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
			<label className={styles.check}>
				<Switch checked={value.showSources} onCheckedChange={showSources => onChange({...value, showSources})} />
				{t("Show readers the sources: marks in the text and a list at the end")}
			</label>
			<div className={styles.ways} role="group" aria-label={t("Pictures")}>
				<label className={styles.check}>
					<Switch checked={pictures.length > 0} onCheckedChange={on => onChange({...value, pictures: on ? (artist ? ["drawn", "found"] : ["found"]) : []})} />
					{t("Pictures: a cover and some in the text")}
				</label>
				{pictures.length ? ways.map(({way, name}) => (
					<label key={way} className={styles.check} data-way="">
						<Checkbox
							checked={pictures.includes(way)}
							onCheckedChange={on => onChange({...value, pictures: ways.map(item => item.way).filter(item => (item === way ? on : pictures.includes(item)))})}
						/>
						{name}
					</label>
				)) : null}
				{pictures.includes("drawn") && !artist ? (
					<p className={app.muted}>
						{pictures.includes("found") ? t("Nobody in the team draws, so all pictures will be found.") : t("Nobody in the team draws, so there will be no pictures. Add an artist or let them be found.")}
					</p>
				) : null}
			</div>
		</div>
	);
}

export function ArticleSettingsDialog({article, team, onSave, onClose}: {
	article: Article;
	team: TeamRole[];
	onSave: (settings: ArticleSettings) => Promise<boolean>;
	onClose: () => void;
}) {
	const {minutes, language: own, languages, reviewPlan, showSources, pictures, publishAt} = article;
	const [value, setValue] = useState<ArticleSettings>({minutes, language: own, languages, reviewPlan, showSources, pictures, publishAt});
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
					<ArticleFields value={value} team={team} written={!["idea", "research", "plan", "plan_review"].includes(article.stage)} onChange={setValue} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy}>{t("Save")}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
