import type {
	MediaKind,
	PostAction,
	PostContent,
	PostStage,
	PostTarget,
	TelegramBot,
	TelegramChannelKind,
	TelegramChannelState,
	TelegramSetup,
} from "./api";
import {t} from "./language";

export const postStageNames: Record<PostStage, string> = {
	get draft() { return t("Draft"); },
	get review() { return t("In review"); },
	get scheduled() { return t("Scheduled"); },
	get published() { return t("Published"); },
	get failed() { return t("Not published"); },
};

/** The Telegram channels of a project: without one its posts have nowhere to go. */
export function projectChannels(setup: Pick<TelegramSetup, "channels"> | null, projectId: string) {
	return setup?.channels.filter(channel => channel.projectId === projectId) ?? [];
}

/** What needs a person comes first. */
export const postStageOrder: PostStage[] = ["review", "failed", "scheduled", "draft", "published"];

export const targetStateNames: Record<PostTarget["state"], string> = {
	get pending() { return t("Waiting to be sent"); },
	get sending() { return t("Sending##state"); },
	get sent() { return t("Sent"); },
	get failed() { return t("Error"); },
	get deleting() { return t("Deleting"); },
	get deleted() { return t("Deleted"); },
};

export const mediaKindNames: Record<MediaKind, string> = {
	get photo() { return t("Photo"); },
	get video() { return t("Video"); },
	get animation() { return t("GIF animation"); },
	get document() { return t("File"); },
	get audio() { return t("Audio"); },
};

export const botStateNames: Record<TelegramBot["state"], string> = {
	get checking() { return t("Checking"); },
	get ok() { return t("Working##bot"); },
	get invalid() { return t("Invalid token"); },
};
export const channelStateNames: Record<TelegramChannelState, string> = {
	get checking() { return t("Checking"); },
	get ok() { return t("Working##bot"); },
	get no_rights() { return t("No right to post"); },
	get left() { return t("The bot is no longer an admin"); },
	get missing() { return t("Not found"); },
};
export const channelKindNames: Record<TelegramChannelKind, string> = {
	get channel() { return t("Channel"); },
	get supergroup() { return t("Supergroup"); },
	get group() { return t("Group##Telegram"); },
};

export const TEXT_LIMIT = 4096;
export const CAPTION_LIMIT = 1024;
export const MEDIA_LIMIT = 10;
export const BUTTON_ROWS = 10;
export const ROW_BUTTONS = 8;
export const POLL_OPTIONS = 10;

export const emptyContent: PostContent = {
	text: "",
	media: [],
	poll: null,
	buttons: [],
	silent: false,
	protect: false,
	pin: false,
	captionAbove: false,
	linkPreview: "auto",
};

/** A text with media is its caption, and Telegram keeps captions shorter. */
export function textLimit(content: Pick<PostContent, "media">) {
	return content.media.length ? CAPTION_LIMIT : TEXT_LIMIT;
}

/** How a file of the issue goes out by default. */
export function mediaKindOf(contentType: string): MediaKind {
	if (contentType === "image/gif") return "animation";
	if (contentType.startsWith("image/")) return "photo";
	if (contentType.startsWith("video/")) return "video";
	if (contentType.startsWith("audio/")) return "audio";
	return "document";
}

/** The kinds of the published post: its files can be replaced, but their number and kinds stay. */
export const sameKinds = (a: PostContent, b: PostContent) =>
	a.media.length === b.media.length && a.media.every((item, index) => item.kind === b.media[index].kind);

export type PostTag = "b" | "i" | "u" | "s" | "spoiler" | "a" | "code" | "pre" | "blockquote" | "emoji";
export type PostNode = string | {tag: PostTag; href?: string; expandable?: boolean; children: PostNode[]};

/** Telegram's tags, what they show as, and the attributes they take (as the API checks them). */
const tags: Record<string, [PostTag, string[]]> = {
	b: ["b", []],
	strong: ["b", []],
	i: ["i", []],
	em: ["i", []],
	u: ["u", []],
	ins: ["u", []],
	s: ["s", []],
	strike: ["s", []],
	del: ["s", []],
	span: ["spoiler", ["class"]],
	"tg-spoiler": ["spoiler", []],
	a: ["a", ["href"]],
	code: ["code", ["class"]],
	pre: ["pre", []],
	blockquote: ["blockquote", ["expandable"]],
	"tg-emoji": ["emoji", ["emoji-id"]],
};

function entity(name: string): string | null {
	const named: Record<string, string> = {lt: "<", gt: ">", amp: "&", quot: '"'};
	if (name in named) return named[name];
	const code = name.startsWith("#x") ? parseInt(name.slice(2), 16) : name.startsWith("#") ? Number(name.slice(1)) : NaN;
	return Number.isInteger(code) && code >= 0 && code <= 0x10ffff && /^#(x[0-9a-f]+|[0-9]+)$/i.test(name)
		? String.fromCodePoint(code)
		: null;
}

/** `name="value"` and bare `name` attributes; null if they are written otherwise. */
function attributes(text: string): Record<string, string> | null {
	const found: Record<string, string> = {};
	let rest = text.trim();
	while (rest) {
		const match = /^([^\s=]+)(?:="([^"]*)")?(?:\s+|$)/.exec(rest);
		if (!match) return null;
		found[match[1]] = match[2] ?? "";
		rest = rest.slice(match[0].length);
	}
	return found;
}

/**
 * Telegram HTML as a tree for the preview, with the length Telegram counts: UTF-16 units of the text without the
 * markup, an entity as one. `error`: the API would refuse the markup; the text is then shown as it is written.
 */
export function readPostHtml(html: string): {nodes: PostNode[]; length: number; error: boolean} {
	const root: PostNode[] = [];
	const open: {name: string; children: PostNode[]}[] = [];
	let length = 0;
	const failed = {nodes: html ? [html] : [], length: html.length, error: true};
	const add = (node: PostNode) => {
		const children = open.at(-1)?.children ?? root;
		const last = children.at(-1);
		if (typeof node === "string" && typeof last === "string") children[children.length - 1] = last + node;
		else children.push(node);
	};
	for (let index = 0; index < html.length; ) {
		const char = html[index];
		if (char === "<") {
			const end = html.indexOf(">", index);
			if (end < 0) return failed;
			const tag = html.slice(index + 1, end);
			index = end + 1;
			if (tag.startsWith("/")) {
				if (open.pop()?.name !== tag.slice(1).trim()) return failed;
				continue;
			}
			const space = tag.search(/\s/);
			const name = space < 0 ? tag : tag.slice(0, space);
			const known = tags[name];
			const written = attributes(space < 0 ? "" : tag.slice(space));
			if (!known || !written || Object.keys(written).some(key => !known[1].includes(key))) return failed;
			if (name === "span" && !written.class?.includes("tg-spoiler")) return failed;
			const node = {
				tag: known[0],
				children: [] as PostNode[],
				...(known[0] === "a" && {href: (written.href ?? "").replaceAll("&amp;", "&")}),
				...(known[0] === "blockquote" && {expandable: "expandable" in written}),
			};
			add(node);
			open.push({name, children: node.children});
		} else if (char === ">") {
			return failed;
		} else if (char === "&") {
			const end = html.indexOf(";", index);
			const decoded = end > index && end - index <= 10 ? entity(html.slice(index + 1, end)) : null;
			if (decoded === null) return failed;
			add(decoded);
			length += 1;
			index = end + 1;
		} else {
			add(char);
			length += 1;
			index += 1;
		}
	}
	return open.length ? failed : {nodes: root, length, error: false};
}

/** Links of the preview and of buttons open only on the web or in Telegram. */
export const safeLink = (href: string) => /^(https?|tg):\/\//i.test(href.trim());

/** What a viewer can do with the post at its stage, the main action first. */
/** `selfPublish`: an agent may publish the post itself, and so may take it back too; approving stays with people. */
export function postActions(stage: PostStage, human: boolean, sent: boolean, selfPublish = false): PostAction[] {
	if (!human) {
		if (stage === "draft") return ["submit"];
		if (!selfPublish) return [];
		return postActions(stage, true, sent).filter(action => action !== "approve");
	}
	switch (stage) {
		case "draft":
			return ["approve", "submit"];
		case "review":
			return ["approve", "return"];
		case "scheduled":
			return ["return"];
		case "failed":
			return sent ? ["retry", "unpublish", "return"] : ["retry", "return"];
		case "published":
			return ["unpublish"];
	}
}

/** Agents change a post until it is accepted, or at any stage when they may publish it themselves; people at any stage. */
export const canEdit = (stage: PostStage, human: boolean, selfPublish = false) => human || selfPublish || stage === "draft" || stage === "review";

/** Reactions as people read them: the emoji and its count; Telegram's own emoji and paid stars by their kind. */
export function reactionLabel(reaction: string): string {
	if (reaction.startsWith("custom:")) return t("custom emoji");
	if (reaction === "paid") return t("stars");
	return reaction;
}

export const reactionTotal = (reactions: Record<string, number>) => Object.values(reactions).reduce((sum, count) => sum + count, 0);
