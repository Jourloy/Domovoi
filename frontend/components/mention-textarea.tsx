"use client";

import {useId, useState, type KeyboardEvent, type RefObject} from "react";
import {flushSync} from "react-dom";
import {Textarea, type TextareaProps} from "@jourloy/00/ui/textarea";
import {t} from "@/lib/language";
import {mentionAt} from "@/lib/mentions";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import styles from "./mention-textarea.module.css";

/** A comment field that suggests the workspace's agents after "@". */
export function MentionTextarea({
	field,
	value,
	onValueChange,
	onKeyDown,
	...props
}: Omit<TextareaProps, "value" | "onChange"> & {
	field: RefObject<HTMLTextAreaElement | null>;
	value: string;
	onValueChange: (value: string) => void;
}) {
	const ws = useWorkspace();
	const [caret, setCaret] = useState<number | null>(null);
	const [active, setActive] = useState(0);
	/** The "@" whose suggestions were closed or already used. */
	const [closedAt, setClosedAt] = useState<number | null>(null);
	const listId = useId();

	const mention = caret === null ? null : mentionAt(value, caret);
	const query = mention?.query.toLowerCase() ?? "";
	const agents =
		mention && mention.start !== closedAt
			? ws.members.filter(member => member.kind === "app" && member.name.toLowerCase().startsWith(query))
			: [];
	const current = Math.min(active, agents.length - 1);

	const choose = (name: string) => {
		if (!mention || caret === null) return;
		const before = `${value.slice(0, mention.start)}@${name} `;
		flushSync(() => {
			onValueChange(before + value.slice(caret).replace(/^ /, ""));
			setClosedAt(mention.start);
		});
		field.current?.setSelectionRange(before.length, before.length);
	};

	const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
		if (agents.length && plain && !event.nativeEvent.isComposing) {
			const step = {ArrowDown: 1, ArrowUp: -1}[event.key];
			if (step) setActive((current + step + agents.length) % agents.length);
			else if (event.key === "Enter" || event.key === "Tab") choose(agents[current].name);
			else if (event.key === "Escape") setClosedAt(mention!.start);
			else return onKeyDown?.(event);
			event.preventDefault();
			return;
		}
		onKeyDown?.(event);
	};

	return (
		<div className={styles.root}>
			<Textarea
				{...props}
				ref={field}
				value={value}
				aria-autocomplete="list"
				aria-controls={agents.length ? listId : undefined}
				aria-activedescendant={agents.length ? `${listId}-${agents[current].id}` : undefined}
				onChange={event => {
					const {value: next, selectionStart} = event.target;
					setCaret(selectionStart);
					setActive(0);
					// The closed "@" is gone: the next one at its place is new.
					if (closedAt !== null && next[closedAt] !== "@") setClosedAt(null);
					onValueChange(next);
				}}
				onSelect={event => setCaret(event.currentTarget.selectionStart)}
				onBlur={() => setCaret(null)}
				onKeyDown={onKey}
			/>
			{agents.length ? (
				<ul id={listId} role="listbox" aria-label={t("Agents")} className={styles.list}>
					{agents.map((agent, index) => (
						<li
							key={agent.id}
							id={`${listId}-${agent.id}`}
							role="option"
							aria-selected={index === current}
							className={styles.option}
							// The field keeps the focus, and with it the caret.
							onMouseDown={event => event.preventDefault()}
							onMouseMove={() => setActive(index)}
							onClick={() => choose(agent.name)}
						>
							<UserAvatar user={agent} size="sm" />
							{agent.name}
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
