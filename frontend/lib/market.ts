import type {Link, Paragraph, TableCell, TableRow} from "mdast";
import {toString} from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import {unified} from "unified";
import {perLanguage, t} from "./language";

type Direction = {key: string; title: string; pros?: string; description?: string; cons?: string; test?: string};
type Finding = {text: string; url?: string};
type Competitor = {
	name: string;
	date: string;
	url?: string;
	reason: string;
	metrics: {label: string; value: string}[];
};
type Online = {name: string; before: string; after: string; url?: string};

const parser = unified().use(remarkParse).use(remarkGfm);
const direction = /^(?:(?:Вариант|Направление|Option|Direction) )?([АБВABC])\s*[.):—–-]\s*(.+)$/u;
const sentences = new Intl.Segmenter("en", {granularity: "sentence"});

function links(node: Paragraph | TableCell) {
	return node.children.filter((child): child is Link => child.type === "link" && /^https?:\/\//i.test(child.url));
}

const percent = perLanguage(locale => new Intl.NumberFormat(locale, {style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero"}));

/** Leave dates and ranges exactly as written, without a calculated trend. Older reports have "4 190" and "16,75". */
export function onlineChange({before, after}: Pick<Online, "before" | "after">) {
	const [from, to] = [before, after].map(value =>
		/^\d+(?:[\s,]\d{3})*(?:[.,]\d{1,2})?$/.test(value)
			? Number(value.replace(/[\s,](?=\d{3})/g, "").replace(",", "."))
			: NaN
	);
	const change = (to - from) / from;
	return Number.isFinite(change) ? percent().format(change) : null;
}

/** Older analysts wrote one bold title and a paragraph per option, without labelled columns. */
function proseDirection(key: string, title: string, body: string): Direction {
	const [idea, test] = body.split(/\s*(?:[Пп]роверка\s*[.:—–-]|\bTest(?:\s*[.:—–]|\s-))\s*/, 2);
	const parts = Array.from(sentences.segment(idea), item => item.segment.trim());
	const risk = parts.findIndex(part => /^(?:Cons?\b|Risks?\b|Минус|Риск)|hard to |more expensive |looks like a bug|трудно |дороже |выглядит как ошибк|выше требования/i.test(part));
	const description = (risk < 0 ? parts : parts.slice(0, risk)).slice(0, 2).join(" ");
	const pros = description.match(/^(?:Pros?|Плюсы?)\s*[.:—–-]\s*(.+)/i)?.[1];
	return {
		key,
		title: title.replace(/\.$/, ""),
		test,
		pros,
		description,
		cons: risk < 0 ? undefined : parts.slice(risk, risk + 2).join(" ").replace(/^(?:Cons?|Минусы?)\s*[.:—–-]\s*/i, ""),
	};
}

function competitor(row: TableRow, labels: string[]): Competitor {
	const [first, reason, ...values] = row.children.map(cell => toString(cell).trim());
	const [name, date = ""] = first.split(" · ");
	const metrics = values.flatMap((value, index) => {
		const label = labels[index + 2];
		if (!value || !label) return [];
		const [peak, reviews] = value.split(" · ");
		if (/^(?:Peak and date · review|Пик и дата · отзыв)/i.test(label) && reviews)
			return [{label: t("Peak and date"), value: peak}, {label: t("Reviews"), value: reviews}];
		return [{label, value}];
	});
	return {name, date, url: links(row.children[0])[0]?.url, reason, metrics};
}

/** Keep the report itself intact. Only the latest analyst message supplies actionable options. */
export function readMarket(markdown: string) {
	const directions: Direction[] = [];
	const issues: Finding[] = [];
	const risks: Finding[] = [];
	const competitors: Competitor[] = [];
	const online: Online[] = [];
	let heading = "";
	let lead = "";
	let period = "";
	let snapshot = "";
	const blocks = parser.parse(markdown).children;
	for (const [index, node] of blocks.entries()) {
		if (node.type === "heading") {
			heading = toString(node).trim();
			const match = heading.match(direction);
			const next = blocks[index + 1];
			if (match) directions.push(proseDirection(match[1], match[2], next?.type === "paragraph" ? toString(next) : ""));
			continue;
		}
		if (node.type === "list") {
			const findings = /^(Подтвержд[её]нные проблемы|Confirmed issues)$/i.test(heading) ? issues
				: /^(Возможные риски|Риски|Potential risks|Risks)$/i.test(heading) ? risks : null;
			for (const item of node.children) {
				const first = item.children[0];
				if (first?.type !== "paragraph") continue;
				if (findings) findings.push({text: toString(first), url: links(first)[0]?.url});
				else {
					const title = toString(first.children[0]);
					const match = title.match(direction);
					if (match) directions.push(proseDirection(match[1], match[2], toString(first).slice(title.length).trim()));
				}
			}
			continue;
		}
		if (node.type === "table") {
			const [header, ...rows] = node.children;
			const labels = header.children.map(cell => toString(cell).trim());
			for (const row of rows) {
				const [first, second, third, fourth] = row.children.map(cell => toString(cell).trim());
				if (!first || !second) continue;
				if (/^(Направление|Вариант|Direction|Option)$/i.test(labels[0]) && /^(Плюсы|Pros)$/i.test(labels[1]) && /^(Минусы|Cons)$/i.test(labels[2])) {
					const match = first.match(direction);
					if (match) directions.push({key: match[1], title: match[2], pros: second, cons: third, test: fourth});
				} else if (/^(Средний онлайн|Average concurrent players)/i.test(heading) && labels.length === 3 && third) {
					period = labels.slice(1).join(" → ");
					online.push({name: first, before: second, after: third, url: row.children.flatMap(links).at(-1)?.url});
				} else if (/^(Игра|Продукт|Конкурент|Сервис|Game|Product|Competitor|Service)( |$)/i.test(labels[0]) || /^(Чем конкурирует|Differentiator)$/i.test(labels[1])) {
					competitors.push(competitor(row, labels));
				}
			}
			continue;
		}
		if (node.type !== "paragraph") continue;
		const text = toString(node).trim();
		const first = node.children[0];
		const bold = first?.type === "strong" ? toString(first) : "";
		const match = bold.match(direction);
		if (match) {
			directions.push(proseDirection(match[1], match[2], text.slice(bold.length).trim()));
			continue;
		}
		if (!lead && !directions.length && !issues.length && !risks.length && !competitors.length) {
			lead = bold.length > 15 ? bold : text;
			if (lead.length > 260) lead = lead.slice(0, 260).replace(/\s+\S*$/, "") + "…";
		}
		if (/^(?:Snapshot |As of |Срез на )/.test(text)) snapshot = text.split(/(?<=\.)\s/)[0];

		// A paragraph can also contain release counts and prices. Keep only linked player pairs.
		const average = text.match(/(?:Average concurrent players|Средний онлайн) (.+?)(?: [—–]|:)/i);
		for (const link of links(node)) {
			const label = toString(link);
			if (average) {
				const pair = label.match(/^([\d\s.,]+)\s+→\s+([\d\s.,]+)\s+(?:for|in|у)\s+(.+)$/);
				if (pair) {
					period = average[1];
					online.push({name: pair[3], before: pair[1], after: pair[2], url: link.url});
				}
			}
			if (/with (?:an identical|the same) (?:name|title)|с (?:идентичным|таким же|тем же) названием/i.test(label) && !/\b(?:may|might|could|possibl[ey]|if|not found)\b|может|возможн|если |не найден/i.test(text)) {
				const next = text.split(label)[1]?.match(/^\.\s+([^.!?]*(?:recommend|рекомендую)[^.!?]*[.!?])/i)?.[1];
				const fact = label[0].toUpperCase() + label.slice(1).replace(/\.$/, "") + ".";
				issues.push({text: next ? fact + " " + next : fact, url: link.url});
			}
		}
		for (const {segment} of sentences.segment(text)) {
			if (/\bdemand\b.*(?:unconfirmed|not (?:yet )?(?:been )?confirmed)|спрос .*не подтвержд[её]н/i.test(segment)) risks.push({text: segment.trim()});
		}
	}
	const unique = new Set(directions.map(option => option.key));
	return {
		lead, issues, risks, competitors, snapshot, online, period,
		directions: unique.size >= 2 && unique.size === directions.length ? directions : [],
	};
}

export function marketDecision(selected: Direction | undefined, comment: string) {
	const choice = selected && t("I choose option {key} — {title}", {key: selected.key, title: selected.title});
	return [choice, comment.trim()].filter(Boolean).join("\n\n") || undefined;
}
