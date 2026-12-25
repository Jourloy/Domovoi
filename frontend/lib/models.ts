/* Rules and wording of the 3D model screens. */
import type {Activity, Attachment, Comment, Model, ModelStage, ModelVersion, User} from "./api";
import {t} from "./language";

export const modelStageNames: Record<ModelStage, string> = {
	get idea() { return t("Description"); },
	get brief() { return t("Brief"); },
	get finding() { return t("Finding a model"); },
	get source_review() { return t("Choosing a model"); },
	get motion_references() { return t("Motion references"); },
	get motion_review() { return t("Key pose review"); },
	get animating() { return t("Animation"); },
	get animation_review() { return t("Animation review"); },
	get saving_animation() { return t("Saving the animation"); },
	get references() { return t("References"); },
	get references_review() { return t("Reference review"); },
	get asset_plan() { return t("Set contents"); },
	get assets() { return t("Making assets"); },
	get planning() { return t("Splitting into sub-issues"); },
	get parts() { return t("Sub-issues"); },
	get modeling() { return t("Modeling"); },
	get model_check() { return t("Model evaluation"); },
	get model_review() { return t("Model review"); },
	get saving() { return t("Saving to the project"); },
	get saved() { return t("Saved"); },
};
const animationStages: ModelStage[] = [
	"finding", "source_review", "motion_references", "motion_review", "animating", "animation_review", "saving_animation",
];
const modelingStages: ModelStage[] = [
	"brief",
	"references",
	"references_review",
	"asset_plan",
	"assets",
	"planning",
	"parts",
	"modeling",
	"model_check",
	"model_review",
	"saving",
];
export const modelStageOrder: ModelStage[] = ["idea", ...animationStages, ...modelingStages, "saved"];

/** What the way of a model has beyond the building: who the team has for it, or what has been done already. */
export type ModelWay = {briefed?: boolean; drawn?: boolean; checked?: boolean};

/** The steps shown above a model: the parts are a share of the building, and what nobody does is not there. */
export function modelSteps(
	stage: ModelStage,
	{briefed, drawn, checked}: ModelWay,
	{automatic, isAnimation, isReference, isSet, setIdentifier, variantOf}: Partial<Model> = {}
) {
	const steps: ModelStage[] = [];
	const drawing: ModelStage[] = drawn ? ["references", "references_review"] : [];
	if (isAnimation)
		steps.push("idea", ...animationStages.filter(item => drawn || (item !== "motion_references" && item !== "motion_review")));
	else if (automatic) steps.push("references", "modeling");
	else {
		if (!setIdentifier) steps.push("idea", ...(briefed ? ["brief" as const] : []), ...drawing);
		// The look of a set is accepted once: a person sees the drawings of one asset only after sending them back.
		else if (drawn) steps.push(...(stage === "references_review" ? drawing : drawing.slice(0, 1)));
		// The assets of a variant are those of the original: there is nothing to plan.
		if (isSet && variantOf) steps.push("assets");
		else if (isSet) steps.push("asset_plan", "assets");
		else if (!isReference) {
			steps.push("modeling");
			if (checked || stage === "model_check") steps.push("model_check");
			steps.push("model_review", "saving");
		}
	}
	const at = stage === "planning" || stage === "parts" ? "modeling" : stage;
	return {steps, current: stage === "saved" ? steps.length : steps.indexOf(at)};
}

/** What taking the last decision back is called, and what it leads to. */
export function modelUndo(stage: ModelStage, to: ModelStage, isReference = false): {button: string; outcome: string} {
	if (stage === "source_review") return {button: t("Back to the description"), outcome: t("Pictures of the models found will stay in the issue.")};
	if (stage === "motion_review") return {button: t("Back to choosing a model"), outcome: t("The references will stay in the issue.")};
	if (stage === "animation_review" && to === "source_review")
		return {button: t("Back to choosing a model"), outcome: t("The animation versions will stay in the issue.")};
	if (stage === "animation_review") return {button: t("Back to reference review"), outcome: t("The animation versions will stay in the issue.")};
	if (stage === "references_review") return {button: t("Back to the description"), outcome: t("The references will stay in the issue.")};
	if (stage === "model_review" && to === "idea") return {button: t("Back to the description"), outcome: t("The finished model versions will stay.")};
	if (stage === "model_review")
		return {button: t("Back to reference review"), outcome: t("The finished model versions will stay.")};
	if (stage === "saved")
		return {
			button: t("Undo acceptance"),
			outcome: isReference ? t("The references will come back to you for review.") : t("The version will come back to you for review. The files will stay in the project."),
		};
	const stop = t("The agent will stop, and anything it has not shown yet will be lost.");
	if (stage === "saving" || stage === "saving_animation")
		return {
			button: t("Undo acceptance"),
			outcome: t("The version will come back to you for review. {stop} Files it has already put in the project will stay there.", {stop}),
		};
	if (to === "idea") return {button: t("Back to the description"), outcome: stop};
	if ((stage === "motion_references" || stage === "animating") && to === "source_review")
		return {button: t("Undo model choice"), outcome: t("The picture will come back to you for review. {stop}", {stop})};
	if (to === "model_review" || reviewStages[to] === stage)
		return {button: t("Undo requested changes"), outcome: t("You will be back at the review. {stop} The text of your changes will stay in the discussion.", {stop})};
	return {button: t("Undo reference acceptance"), outcome: t("The references will come back to you for review. {stop}", {stop})};
}

/** References have a section of their own; all the rest of `models` is under "3D models". */
export function modelPage(model: Pick<Model, "isReference">) {
	return model.isReference ? "reference" : "model";
}

/** Only Codex and Antigravity (Gemini) have an image tool; the API tells them by their names as well. */
export function canDraw(user: Pick<User, "kind" | "name">): boolean {
	const words = user.name.toLowerCase().split(/[^a-z]+/);
	return user.kind === "app" && (words.includes("codex") || words.includes("antigravity"));
}

/** The next step is the viewer's: an agent's question, their model to describe or judge, or a stage nobody answers for. */
export function modelWaitsFor(model: Pick<Model, "stage" | "assignee" | "questionId">, viewerId: string): boolean {
	if (model.questionId) return true;
	return model.stage !== "saved" && model.stage !== "assets" && (!model.assignee || model.assignee.id === viewerId);
}

/** A list shows a set in place of its assets, and the set waits for a person together with any of them. */
export function modelList<T extends Pick<Model, "identifier" | "setIdentifier" | "stage" | "assignee" | "questionId">>(
	models: T[],
	viewerId: string
) {
	return models
		.filter(model => !model.setIdentifier)
		.map(model => {
			const waitingAssets = models.filter(
				asset => asset.setIdentifier === model.identifier && modelWaitsFor(asset, viewerId)
			).length;
			return {model, waitingAssets, waits: waitingAssets > 0 || modelWaitsFor(model, viewerId)};
		});
}

const reviewStages: Partial<Record<ModelStage, ModelVersion["stage"]>> = {
	source_review: "finding",
	motion_review: "motion_references",
	animation_review: "animating",
	references_review: "references",
	model_review: "modeling",
	model_check: "modeling",
};

export function modelReviewVersion(model: Pick<Model, "stage" | "versions">) {
	return model.versions.find(version => version.stage === reviewStages[model.stage]);
}

/** Follow the current work until a person chooses another tab. Undo leaves previous versions in place. */
export function modelStartTab(model: Pick<Model, "stage" | "parts" | "versions" | "isSet">) {
	if (model.isSet && (model.stage === "assets" || model.stage === "saved")) return "assets";
	if (model.stage === "idea") return "description";
	if (model.stage === "parts" && model.parts.length) return "parts";
	const review = modelReviewVersion(model);
	if (review) return review.stage;
	if (model.stage === "saved") return model.versions[0]?.stage ?? "description";
	if (animationStages.includes(model.stage)) {
		const limit = animationStages.indexOf(model.stage);
		// References the animation was made from are no stage of its own: they are older than the rest and come last.
		return model.versions.find(version => animationStages.indexOf(version.stage) <= limit)?.stage ?? "description";
	}
	const drawing = model.stage === "references" || model.stage === "references_review";
	if (!drawing && model.versions.some(version => version.stage === "modeling")) return "modeling";
	return model.versions.find(version => version.stage === "references" || version.stage === "brief")?.stage ?? "description";
}

export function assetList(text: string, total: number) {
	const requestedAssets = text.split("\n").map(line => line.trim()).filter(Boolean);
	const remaining = total - requestedAssets.length;
	const error = remaining < 0
		? t("The list has more assets than you chose. Remove the extra lines or raise the number.")
		: requestedAssets.some(line => Array.from(line).length > 2000)
			? t("Shorten each asset description to 2,000 characters.")
			: null;
	return {requestedAssets, remaining, error};
}

/** Keep the order and captions of the agent's Markdown, independently of upload order. */
export function versionContents(body: string, attachments: Attachment[]) {
	const byId = new Map(attachments.map(file => [file.id, file]));
	const seen = new Set<string>();
	const media: {id: string; url: string; caption: string; video: boolean}[] = [];
	const files: Attachment[] = [];
	const text = body.replace(
		/!?\[((?:\\.|[^\]\\\n])*)\]\(attachment:([^\s)]+)\)/g,
		(link, label: string, id: string, offset: number) => {
			const file = byId.get(id);
			if (!file?.downloadUrl) return link;
			if (!seen.has(id)) {
				seen.add(id);
				if (file.url && /^(image|video)\//.test(file.contentType)) {
					const caption = label.replace(/\\([\\[\]*`<])/g, "$1").trim() || file.fileName;
					media.push({id, url: file.url, caption, video: file.contentType.startsWith("video/")});
				} else {
					files.push(file);
				}
			}
			// A file on its own line is already in the gallery or the downloads. Keep links in prose intact.
			const before = body.slice(body.lastIndexOf("\n", offset) + 1, offset);
			const after = body.slice(offset + link.length).split("\n", 1)[0];
			return before.trim() || after.trim() ? link : "";
		}
	);
	return {media, files, text: text.trim()};
}

/** How the latest version of a model looks: from an angle if the agent has shown it so, a video only without pictures. */
export function modelPicture(versions: ModelVersion[], attachments: Attachment[]) {
	const version = versions.find(item => item.stage === "modeling") ?? versions.find(item => item.stage === "references" && !item.ofSet);
	if (!version) return undefined;
	const {media} = versionContents(version.body, attachments);
	const pictures = media.filter(item => !item.video);
	const angled = new Set(attachments.filter(file => file.fileName.startsWith("three-quarter")).map(file => file.id));
	return pictures.find(item => angled.has(item.id)) ?? pictures[0] ?? media[0];
}

/** Keep whole conversations with people, including the context of a question or a human reply, and why an agent has sent
    back what a person had accepted: that comment is of the same moment as the change of the stage. */
export function modelConversation(comments: Comment[], questionId: string | null, activity: Activity[] = []) {
	const returns = new Set(
		activity
			.filter(item => item.kind === "stage" && item.from?.startsWith("saving") && item.to !== "saved")
			.map(item => item.createdAt)
	);
	const threads = new Set(
		comments
			.filter(item => item.author.kind === "human" || item.evaluation || item.id === questionId || returns.has(item.createdAt))
			.map(item => item.parentId ?? item.id)
	);
	return comments.filter(item => threads.has(item.parentId ?? item.id));
}
