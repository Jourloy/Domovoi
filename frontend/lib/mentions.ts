/*
 * "@name" of an agent in comments. Whom a comment calls is decided by the API (Comment.mentions, docs/api.md);
 * here are only the suggestions while typing and the highlight of what the API found.
 */

const BEFORE = String.raw`(?<![\p{L}\p{N}_.])`;

/** The agent name being typed right before the caret: where its "@" is and what follows it. */
export function mentionAt(text: string, caret: number): {start: number; query: string} | null {
	const match = new RegExp(`${BEFORE}@([^@\\n]*)$`, "u").exec(text.slice(0, caret));
	return match && {start: match.index, query: match[1]};
}

type Node = {type: string; value?: string; children?: Node[]; data?: object};

/** A remark plugin that wraps the mentions of these names in <mark>; code is left as it is. */
export function remarkMentions(names: string[]) {
	const list = [...names]
		.sort((a, b) => b.length - a.length)
		.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
		.join("|");
	const pattern = new RegExp(`(${BEFORE}@(?:${list})(?![\\p{L}\\p{N}_-]))`, "iu");
	const walk = (node: Node) => {
		node.children = node.children?.flatMap(child => {
			if (child.type !== "text") {
				walk(child);
				return [child];
			}
			// split() with a group puts what it found at the odd places.
			return child.value!.split(pattern).map((value, index): Node => {
				const text = {type: "text", value};
				return index % 2 ? {type: "mention", data: {hName: "mark"}, children: [text]} : text;
			});
		});
	};
	return () => (names.length ? walk : undefined);
}
