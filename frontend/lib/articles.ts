/* Rules and wording of the article screens. */
import type {Article, ArticleCredit, ArticleFact, ArticlePublication, ArticleSource, ArticleStage, ArticleVersion, BlogCheck, Comment, KnowledgeUse} from "./api";
import {t} from "./language";

export const articleStageNames: Record<ArticleStage, string> = {
	get idea() { return t("Topic"); },
	get research() { return t("Research"); },
	get plan() { return t("Outline"); },
	get plan_review() { return t("Outline review"); },
	get writing() { return t("Writing"); },
	get check() { return t("Fact check"); },
	get pictures() { return t("Pictures"); },
	get review() { return t("Article review"); },
	get localization() { return t("Translations"); },
	get publication() { return t("Publication"); },
	get published() { return t("Published"); },
};
export const articleStageOrder: ArticleStage[] = [
	"idea", "research", "plan", "plan_review", "writing", "check", "pictures", "review", "localization", "publication", "published",
];

/** How long an article may take to read. */
export const readingTimes = [5, 10, 15, 20, 30, 45, 60];

/** The steps shown above an article: what nobody does and what is not asked for is not there. */
export function articleSteps(article: Pick<Article, "stage" | "reviewPlan" | "languages">, has: {checker: boolean; pictures: boolean}) {
	const {stage} = article;
	const steps = articleStageOrder.filter(
		item =>
			item !== "published" &&
			(item !== "plan_review" || article.reviewPlan || stage === item) &&
			(item !== "check" || has.checker || stage === item) &&
			(item !== "pictures" || has.pictures || stage === item) &&
			(item !== "localization" || article.languages.length > 0 || stage === item)
	);
	return {steps, current: stage === "published" ? steps.length : steps.indexOf(stage)};
}

/** Reviews and a publication that needs a person wait for whoever asked for the article: the API names them as the assignee. */
export function articleWaitsFor(article: Pick<Article, "stage" | "assignee" | "questionId" | "creator">, userId: string): boolean {
	if (article.questionId) return article.creator.id === userId;
	return article.stage !== "published" && article.assignee?.id === userId;
}

/** What taking the last decision back is called, and what it leads to. */
export function articleUndo(to: ArticleStage): {button: string; outcome: string} {
	const stop = t("The agent will stop, and anything it has not shown yet will be lost.");
	if (to === "idea") return {button: t("Back to the topic"), outcome: stop};
	if (to === "plan_review") return {button: t("Back to the outline review"), outcome: stop};
	return {button: t("Back to the article review"), outcome: stop};
}

/** The newest version of a kind; of a text also in a language. */
export const latestOf = (versions: ArticleVersion[], kind: ArticleVersion["kind"], language?: string) =>
	versions.find(version => version.kind === kind && (!language || version.language === language));

/** Code is left alone: "[^1]" in it is not a fact. */
const outsideCode = (text: string, change: (part: string) => string) =>
	text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, index) => (index % 2 ? part : change(part))).join("");

/** The text as readers get it: a mark of a fact becomes the number of its source and leads there. */
export function withSources(text: string, facts: ArticleFact[], sources: ArticleSource[]): string {
	return outsideCode(text, part =>
		part.replace(/(?:\[\^\d+\])+/g, marks => {
			const numbers = [...marks.matchAll(/\d+/g)].flatMap(([mark]) => facts.find(fact => fact.number === Number(mark))?.source ?? []);
			return [...new Set(numbers)]
				.map(number => {
					const url = sources.find(source => source.number === number)?.url;
					return url ? ` [\\[${number}\\]](<${url}>)` : ` \\[${number}\\]`;
				})
				.join("");
		})
	);
}

/** The text without the marks, for an article that does not show its sources. */
export const withoutSources = (text: string) => outsideCode(text, part => part.replace(/\[\^\d+\]/g, ""));

const plain = (text: string) => text.replace(/[\\`*_{}[\]<>#+!|~&$^=@%?]/g, "\\$&");
/** The line under a found picture, the same as the API gives to the blog. */
export function creditLine({title, author, license, licenseUrl, url}: ArticleCredit): string {
	return `*[${plain(title)}](<${url}>) · ${plain(author)} · ${licenseUrl ? `[${plain(license)}](<${licenseUrl}>)` : plain(license)}*`;
}
export const withCredits = (text: string, credits: ArticleCredit[]) =>
	text.split("\n").map(line => {
		const shown = credits.filter(credit => line.includes(`](attachment:${credit.attachmentId}`));
		return [line, ...shown.map(credit => `\n${creditLine(credit)}`)].join("\n");
	}).join("\n");

/** Words of a text as the API counts them, without what is on the pictures: two signs of a language without spaces are a word. */
export function wordCount(text: string): number {
	const plain = text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[\^\d+\]/g, "");
	const signs = plain.match(/[\u3040-\u30ff\u3400-\u9fff]/g)?.length ?? 0;
	const words = plain.split(/[\s\u3040-\u30ff\u3400-\u9fff]+/).filter(word => /[\p{L}\p{N}]/u.test(word) && !word.startsWith("http"));
	return Math.round(words.length + signs / 2);
}
/** At the pace the API sets the length by. */
export const readingMinutes = (text: string) => Math.max(1, Math.round(wordCount(text) / 200));

export const knowledgeUses: {value: KnowledgeUse; name: string; about: string}[] = [
	{value: "cite", get name() { return t("Cite"); }, get about() { return t("Agents may name it as a source, so it can become public."); }},
	{value: "context", get name() { return t("Only to understand"); }, get about() { return t("Helps agents to get the subject right. It is not cited, and agents that search the web do not get it."); }},
	{value: "style", get name() { return t("Style to follow"); }, get about() { return t("A sample of how your articles sound."); }},
];

export const blogCheckNames: Record<BlogCheck, string> = {
	get opens() { return t("The page opens"); },
	get indexed() { return t("Search engines may show it"); },
	get title() { return t("Title"); },
	get description() { return t("Description"); },
	get canonical() { return t("Main address of the page"); },
	get data() { return t("Article data for search engines"); },
	get languages() { return t("Links to the other languages"); },
	get sitemap() { return t("Listed in the sitemap"); },
};

/** What is happening with the article in one language on the blog. */
export type PublicationState = "removing" | "failed" | "retrying" | "live" | "waiting" | "none";
export function publicationState(publication: ArticlePublication | undefined, scheduled: boolean): PublicationState {
	if (publication && publication.attempts > 0) return publication.retryAt ? "retrying" : "failed";
	if (publication?.removing) return "removing";
	if (publication?.versionId) return "live";
	return scheduled ? "waiting" : "none";
}

/** The tab an article opens with: what the stage is about. */
export function articleStartTab(article: Pick<Article, "stage" | "versions" | "publications">): "publication" | "text" | "plan" | "research" | "topic" {
	if (article.stage === "published" || article.publications.some(item => item.attempts > 0)) return "publication";
	if (latestOf(article.versions, "text")) return "text";
	if (latestOf(article.versions, "plan")) return "plan";
	return latestOf(article.versions, "research") ? "research" : "topic";
}

/** People's words and what answers them; the reports of agents are in the full history. */
export function articleConversation(comments: Comment[], questionId: string | null): Comment[] {
	const roots = new Set(comments.filter(comment => comment.author.kind !== "app" || comment.id === questionId).map(comment => comment.parentId ?? comment.id));
	return comments.filter(comment => roots.has(comment.parentId ?? comment.id));
}
