import {createElement, type CSSProperties, type ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./record-list.module.css";

export type EditorialRecord = {
	id?: string;
	index?: ReactNode;
	title: ReactNode;
	description?: ReactNode;
	meta?: ReactNode;
	action?: ReactNode;
};

export type RecordRowProps = EditorialRecord & {
	indexVoice?: "marker" | "tabular";
	titleLevel?: 3 | 4;
	tone?: "ink" | "paper";
	className?: string;
};

export function RecordRow({
	id,
	index,
	title,
	description,
	meta,
	action,
	indexVoice = "marker",
	titleLevel = 3,
	tone = "ink",
	className,
}: RecordRowProps) {
	const TitleTag = titleLevel === 4 ? "h4" : "h3";

	return (
		<div id={id} className={cn(styles.row, tone === "paper" ? styles.tonePaper : styles.toneInk, className)}>
			<div className={cn(styles.index, indexVoice === "tabular" ? styles.indexTabular : styles.indexMarker)}>
				{index}
			</div>
			<div className={styles.content}>
				{createElement(TitleTag, {className: styles.title}, title)}
				{description ? <div className={styles.description}>{description}</div> : null}
			</div>
			{meta || action ? (
				<div className={styles.right}>
					{meta ? <div className={styles.meta}>{meta}</div> : null}
					{action ? <div className={styles.action}>{action}</div> : null}
				</div>
			) : null}
		</div>
	);
}

export type RecordListProps = {
	items: EditorialRecord[];
	layout?: "stack" | "columns";
	columns?: 2 | 3 | 4;
	indexVoice?: "marker" | "tabular";
	titleLevel?: 3 | 4;
	rules?: "all" | "inner";
	tone?: "ink" | "paper";
	className?: string;
};

export function RecordList({
	items,
	layout = "stack",
	columns = 2,
	indexVoice = "marker",
	titleLevel = 3,
	rules = "all",
	tone = "ink",
	className,
}: RecordListProps) {
	const style = {"--ed-record-columns": columns} as CSSProperties & Record<"--ed-record-columns", number>;

	return (
		<div
			className={cn(
				styles.root,
				layout === "columns" ? styles.columns : styles.stack,
				rules === "all" ? styles.rulesAll : styles.rulesInner,
				tone === "paper" ? styles.tonePaper : styles.toneInk,
				className
			)}
			data-layout={layout}
			data-rules={rules}
			style={style}
		>
			{items.map((item, itemIndex) => (
				<RecordRow
					key={item.id ?? itemIndex}
					{...item}
					index={item.index ?? String(itemIndex + 1).padStart(2, "0")}
					indexVoice={indexVoice}
					titleLevel={titleLevel}
					tone={tone}
				/>
			))}
		</div>
	);
}
