import type {Nodes} from "mdast";
import {toString} from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import {unified} from "unified";

const parser = unified().use(remarkParse).use(remarkGfm);
/** About two lines of the project page. */
const SHORT = 200;

function firstParagraph(node: Nodes): string {
	if (node.type === "paragraph") return toString(node, {includeImageAlt: false}).trim();
	if (!("children" in node)) return "";
	for (const child of node.children) {
		const text = firstParagraph(child);
		if (text) return text;
	}
	return "";
}

/** The first paragraph of a long text without its markup; null when the text is short enough to show whole. */
export function brief(markdown: string): string | null {
	const tree = parser.parse(markdown);
	const text = firstParagraph(tree);
	const short = tree.children.length === 1 && tree.children[0].type === "paragraph" && text && text.length <= SHORT;
	return short ? null : text;
}
