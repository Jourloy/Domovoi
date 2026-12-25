
/* Files of a text that is still being written. Until it is saved the text names them by number, "attachment:1"; then
   `withIds` puts in the ids the API gave. */

/** What shows the file in a text; a name cannot break out of it. */
export function fileMarkdown(key: number, name: string, type: string): string {
	const label = name.replace(/[\\[\]*`<]/g, "\\$&");
	return /^(image|video|audio)\//.test(type) ? `![${label}](attachment:${key})` : `[${label}](attachment:${key})`;
}

/** Puts the blocks in place of the selection, each in its own paragraph, and the caret after them. */
export function insertBlocks(text: string, start: number, end: number, blocks: string[]): {text: string; caret: number} {
	const before = text.slice(0, start);
	const after = text.slice(end);
	const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
	const trail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
	const head = before + lead + blocks.join("\n\n") + trail;
	return {text: head + after, caret: head.length};
}

export function namesFile(text: string, key: number): boolean {
	return text.includes(`(attachment:${key})`);
}

export function withoutFile(text: string, key: number): string {
	return text.replace(new RegExp(`!?\\[(?:\\\\.|[^\\]\\\\])*\\]\\(attachment:${key}\\)\\n{0,2}`, "g"), "");
}

export function withIds(text: string, ids: ReadonlyMap<number, string>): string {
	return text.replace(/\(attachment:(\d+)\)/g, (named, key: string) => {
		const id = ids.get(Number(key));
		return id ? `(attachment:${id})` : named;
	});
}
