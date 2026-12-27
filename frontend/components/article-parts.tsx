"use client";

import {CheckIcon, ImageIcon, PencilIcon, XIcon} from "lucide-react";
import {useId, useRef, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {SelectBox} from "@jourloy/00/cast/select";
import {Badge} from "@jourloy/00/ui/badge";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Article, type ArticleFact, type ArticlePublication, type ArticleVersion} from "@/lib/api";
import {languageName} from "@/lib/analytics";
import {blogCheckNames, latestOf, publicationState, readingMinutes, creditLine, withCredits, withoutSources, withSources, wordCount, type PublicationState} from "@/lib/articles";
import {ago, count, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import type {Run} from "./article-view";
import {useAddAttachment, useAttachments} from "./attachments";
import {DraftFiles, useDraftFiles} from "./draft-files";
import {UserAvatar} from "./icons";
import {Markdown} from "./markdown";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import draft from "./draft-files.module.css";
import issueStyles from "./issue.module.css";
import page from "./model.module.css";
import styles from "./articles.module.css";

/** Whose version it is, and the choice of an older one. */
function Versions({versions, shown, onSelect}: {versions: ArticleVersion[]; shown: ArticleVersion; onSelect: (id: string) => void}) {
	const nameOf = (version: ArticleVersion) => t("Version {number}", {number: version.number});
	return (
		<>
			{versions.length > 1 ? (
				<SelectBox
					size="sm"
					aria-label={t("Version")}
					value={shown.id}
					onChange={onSelect}
					options={versions.map((version, index) => ({value: version.id, label: `${nameOf(version)}${index ? "" : t(" · latest")}`}))}
				/>
			) : (
				<strong>{nameOf(shown)}</strong>
			)}
			<span className={page.byline}>
				<UserAvatar user={shown.author} size="sm" />
				{shown.author.name || t("Member")}
				<time dateTime={shown.createdAt} title={formatDateTime(shown.createdAt)}>{ago(shown.createdAt)}</time>
			</span>
		</>
	);
}

/** An outline, or what was found. */
export function Writing({article, kind}: {article: Article; kind: "plan" | "research"}) {
	const [chosen, setChosen] = useState("");
	const versions = article.versions.filter(version => version.kind === kind);
	const shown = versions.find(version => version.id === chosen) ?? versions[0];
	return shown ? (
		<div className={page.version}>
			<div className={page.toolbar}>
				<Versions versions={versions} shown={shown} onSelect={setChosen} />
			</div>
			<Markdown text={withSources(shown.body, article.facts, article.sources)} tone="article" />
		</div>
	) : null;
}

/** The text in every language, as readers get it, and its correction by hand. */
export function Texts({article, run}: {article: Article; run: Run}) {
	const [language, setLanguage] = useState(article.language);
	const [chosen, setChosen] = useState("");
	const [editing, setEditing] = useState(false);
	const {stage} = article;
	const languages = [article.language, ...article.languages].filter(code => latestOf(article.versions, "text", code));
	const own = languages.includes(language) ? language : article.language;
	const versions = article.versions.filter(version => version.kind === "text" && version.language === own);
	const shown = versions.find(version => version.id === chosen) ?? versions[0];
	if (!shown) return null;
	const original = own === article.language;
	const editable = shown === versions[0] && (original ? stage === "review" || stage === "writing" : stage === "localization" || stage === "publication");
	const words = wordCount(shown.body);
	const read = shown.body.matchAll(/\[\^(\d+)\]/g);
	const used = new Set([...read].map(([, mark]) => article.facts.find(fact => fact.number === Number(mark))?.source));
	const sources = article.sources.filter(source => used.has(source.number));

	if (editing) return <TextForm article={article} version={shown} run={run} onClose={() => setEditing(false)} />;
	return (
		<div className={page.version}>
			<div className={page.toolbar}>
				{languages.length > 1 ? (
					<SelectBox
						size="sm"
						aria-label={t("Language")}
						value={own}
						onChange={next => {
							setLanguage(next);
							setChosen("");
						}}
						options={languages.map(code => ({value: code, label: languageName(code)}))}
					/>
				) : null}
				<Versions versions={versions} shown={shown} onSelect={setChosen} />
				<span className={styles.length}>
					{count(words, ["word", "words"])} · {t("{minutes}\u00a0min", {minutes: readingMinutes(shown.body)})}
				</span>
				{editable ? (
					<Button size="sm" variant="outline" onClick={() => setEditing(true)}>
						<PencilIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Correct the text")}
					</Button>
				) : null}
			</div>
			{shown.sourceId && article.acceptedVersionId && shown.sourceId !== article.acceptedVersionId ? (
				<p className={issueStyles.muted}>{t("This is a translation of an earlier text.")}</p>
			) : null}
			<div className={styles.article} lang={own}>
				<Cover article={article} version={shown} run={run} />
				<h2>{shown.title}</h2>
				<Markdown text={withCredits(article.showSources ? withSources(shown.body, article.facts, article.sources) : withoutSources(shown.body), article.credits)} tone="article" />
			</div>
			{article.showSources && sources.length ? (
				<section className={styles.cited} aria-label={t("Sources")}>
					<h3 className={app.h3}>{t("Sources")}</h3>
					<ol>
						{sources.map(source => (
							<li key={source.number} value={source.number}>
								{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer nofollow">{source.title}</a> : source.title}
								{source.published ? <span className={app.muted}> {source.published}</span> : null}
							</li>
						))}
					</ol>
				</section>
			) : null}
			<dl className={styles.search}>
				<dt>{t("Address")}</dt>
				<dd>/{shown.slug}</dd>
				<dt>{t("In search results")}</dt>
				<dd>{shown.description}</dd>
				{shown.tags.length ? (
					<>
						<dt>{t("Tags")}</dt>
						<dd>{shown.tags.join(", ")}</dd>
					</>
				) : null}
			</dl>
		</div>
	);
}

/** One picture for all languages; its description is in each. */
function Cover({article, version, run}: {article: Article; version: ArticleVersion; run: Run}) {
	const ws = useWorkspace();
	const attachments = useAttachments();
	const add = useAddAttachment();
	const input = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	const file = attachments?.find(item => item.id === article.coverId);
	const credit = article.credits.find(item => item.attachmentId === article.coverId);
	const save = (attachmentId: string | null, alt: string) =>
		run(() => api.setArticleCover(ws.slug, article.identifier, {attachmentId, alt}), t("Could not change the cover."));
	const upload = async (picture: File) => {
		setBusy(true);
		try {
			const {attachment} = await api.uploadAttachment(ws.slug, article.identifier, picture, () => {}, new AbortController().signal);
			add(attachment);
			await save(attachment.id, article.title);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not upload the file. Try again.")), type: "error"});
		}
		setBusy(false);
	};
	return (
		<div className={styles.cover}>
			{file?.url ? (
				// eslint-disable-next-line @next/next/no-img-element -- signed storage URL
				<img src={file.url} alt={version.coverAlt || article.coverAlt} />
			) : null}
			{credit ? <Markdown text={creditLine(credit)} tone="article" /> : null}
			<div className={issueStyles.formActions}>
				<Button size="sm" variant="ghost" disabled={busy} onClick={() => input.current?.click()}>
					<ImageIcon aria-hidden="true" strokeWidth={1.5} />
					{busy ? t("Uploading files") : article.coverId ? t("Replace the cover") : t("Add a cover")}
				</Button>
				{article.coverId ? (
					<Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null, "")}>
						<XIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Remove the cover")}
					</Button>
				) : null}
			</div>
			<input
				ref={input}
				type="file"
				accept="image/png,image/jpeg,image/webp"
				className={app.srOnly}
				tabIndex={-1}
				aria-hidden="true"
				onChange={event => {
					const [picture] = event.target.files ?? [];
					if (picture) void upload(picture);
					event.target.value = "";
				}}
			/>
		</div>
	);
}

function TextForm({article, version, run, onClose}: {article: Article; version: ArticleVersion; run: Run; onClose: () => void}) {
	const ws = useWorkspace();
	const id = useId();
	const [title, setTitle] = useState(version.title);
	const [slug, setSlug] = useState(version.slug);
	const [description, setDescription] = useState(version.description);
	const [tags, setTags] = useState(version.tags.join(", "));
	const [body, setBody] = useState(version.body);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const drafts = useDraftFiles({text: body, onTextChange: setBody, identifier: article.identifier});
	const save = async () => {
		setError(drafts.trouble);
		if (drafts.trouble) return;
		setBusy(true);
		const {language, coverAlt} = version;
		const text = {
			language, coverAlt, title: title.trim(), slug: slug.trim(), description: description.trim(),
			tags: tags.split(",").map(tag => tag.trim()).filter(Boolean),
			body: drafts.finalText(),
		};
		if (await run(() => api.saveArticleText(ws.slug, article.identifier, text), t("Could not save the text. It is kept here, try again."))) onClose();
		else setBusy(false);
	};
	return (
		<div ref={drafts.zone} className={issueStyles.descriptionForm} onPaste={drafts.onPaste}>
			<Field>
				<FieldLabel htmlFor={`${id}-title`}>{t("Title")}</FieldLabel>
				<Input id={`${id}-title`} value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-body`}>{t("Text")}</FieldLabel>
				<Textarea
					ref={drafts.field}
					id={`${id}-body`}
					className={`${styles.body} ${drafts.dropping ? draft.dropping : ""}`}
					value={body}
					rows={24}
					onChange={event => setBody(event.target.value)}
				/>
				<FieldDescription>{t("Markdown. Marks like [^12] tie a statement to its fact: move them together with the words.")}</FieldDescription>
				<DraftFiles drafts={drafts} />
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-description`}>{t("Description for search results")}</FieldLabel>
				<Textarea id={`${id}-description`} value={description} rows={2} maxLength={200} onChange={event => setDescription(event.target.value)} />
			</Field>
			<div className={styles.pair}>
				<Field>
					<FieldLabel htmlFor={`${id}-slug`}>{t("Address")}</FieldLabel>
					<Input id={`${id}-slug`} value={slug} maxLength={80} onChange={event => setSlug(event.target.value)} />
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-tags`}>{t("Tags, separated by commas")}</FieldLabel>
					<Input id={`${id}-tags`} value={tags} onChange={event => setTags(event.target.value)} />
				</Field>
			</div>
			{error ? <FieldError>{error}</FieldError> : null}
			<div className={issueStyles.formActions}>
				<Button disabled={busy || drafts.uploading} onClick={() => void save()}>{drafts.uploading ? t("Uploading files") : t("Save as a new version")}</Button>
				<Button variant="outline" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
			</div>
		</div>
	);
}

const factStates: Record<ArticleFact["state"], {name: string; about: string}> = {
	found: {get name() { return t("Quote found"); }, get about() { return t("The app has opened the source and found these words there."); }},
	unread: {get name() { return t("Not checked"); }, get about() { return t("The page did not open for the app, so nobody but the agent has seen the quote."); }},
	wrong: {get name() { return t("Turned down"); }, get about() { return t("The check has found that this does not follow from the source. The text may not rely on it."); }},
};

/** Every source with what was taken from it. */
export function Sources({article}: {article: Article}) {
	const {facts} = article;
	const checked = facts.filter(fact => fact.state === "found").length;
	return (
		<div className={styles.sources}>
			<p className={issueStyles.muted}>
				{t("The app has found {checked} of {all} quotes at their sources. The rest is marked: look at it yourself.", {checked, all: facts.length})}
			</p>
			<ol>
				{article.sources.map(source => (
					<li key={source.number} value={source.number}>
						<h3>
							<span className={app.muted}>{source.number}</span>{" "}
							{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer nofollow">{source.title}</a> : source.title}
						</h3>
						<p className={app.muted}>
							{[source.url ? new URL(source.url).hostname.replace(/^www\./, "") : t("From the knowledge of the project"), source.published].filter(Boolean).join(" · ")}
						</p>
						<ul>
							{facts.filter(fact => fact.source === source.number).map(fact => (
								<li key={fact.number} data-state={fact.state}>
									<p>{fact.claim}</p>
									{fact.quote ? <blockquote>{fact.quote}</blockquote> : null}
									<span title={factStates[fact.state].about} className={styles.state}>
										{fact.state === "found" ? <CheckIcon aria-hidden="true" size={14} strokeWidth={2} /> : null}
										{factStates[fact.state].name}
										{fact.note ? `: ${fact.note}` : ""}
									</span>
								</li>
							))}
						</ul>
					</li>
				))}
			</ol>
		</div>
	);
}

const stateNames: Record<PublicationState, string> = {
	get live() { return t("In the blog"); },
	get waiting() { return t("Waits for its time"); },
	get none() { return t("Not in the blog"); },
	get retrying() { return t("Did not work, will be sent again"); },
	get failed() { return t("Did not work"); },
	get removing() { return t("Being taken off"); },
};

/** Where the article is in every language, and what search engines see there. */
export function Publications({article}: {article: Article}) {
	const languages = [...new Set([article.language, ...article.languages, ...article.publications.map(item => item.language)])];
	if (!article.publications.length && article.stage === "published") {
		return <p className={issueStyles.muted}>{t("You have published it yourself, so Domovoi does not know the address.")}</p>;
	}
	return (
		<ul className={styles.publications}>
			{languages.map(language => (
				<Page
					key={language}
					language={language}
					publication={article.publications.find(item => item.language === language)}
					scheduled={Boolean(article.publishAt)}
				/>
			))}
		</ul>
	);
}

function Page({language, publication, scheduled}: {language: string; publication?: ArticlePublication; scheduled: boolean}) {
	const state = publicationState(publication, scheduled);
	return (
		<li>
			<div className={styles.pageHead}>
				<strong>{languageName(language)}</strong>
				<Badge variant="outline" data-state={state}>{stateNames[state]}</Badge>
			</div>
			{publication?.url ? <a href={publication.url} target="_blank" rel="noopener noreferrer">{publication.url}</a> : null}
			{publication?.error ? (
				<p className={styles.trouble}>
					{t(publication.error)} {publication.details}
					{publication.retryAt ? ` ${t("Next attempt: {dateTime}.", {dateTime: formatDateTime(publication.retryAt)})}` : null}
				</p>
			) : null}
			{publication?.live ? (
				<ul className={styles.checks} aria-label={t("What search engines see")}>
					{publication.live.map(check => (
						<li key={check.name} data-ok={check.ok || undefined}>
							{check.ok ? <CheckIcon aria-hidden="true" size={14} strokeWidth={2} /> : <XIcon aria-hidden="true" size={14} strokeWidth={2} />}
							{blogCheckNames[check.name] ?? check.name}
							<span className={app.srOnly}>{check.ok ? t("— yes") : t("— no")}</span>
						</li>
					))}
				</ul>
			) : state === "live" ? (
				<p className={app.muted}>{t("The page is checked in half a minute.")}</p>
			) : null}
		</li>
	);
}
