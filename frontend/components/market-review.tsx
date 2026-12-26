"use client";

import {CheckIcon, ExternalLinkIcon} from "lucide-react";
import {useMemo, useState, type ReactNode} from "react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {Button} from "@/components/cast/button";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Textarea} from "@jourloy/00/ui/textarea";
import type {Build} from "@/lib/api";
import {t} from "@/lib/language";
import {marketDecision, onlineChange, readMarket} from "@/lib/market";
import {Markdown} from "./markdown";
import app from "./app.module.css";
import styles from "./market-review.module.css";

type Report = ReturnType<typeof readMarket>;
type ReviewProps = {
	build: Pick<Build, "market" | "artistId" | "workers">;
	busy: boolean;
	onDecide?: (action: "approve" | "revise", note?: string) => void;
};

const labels = {get report() { return t("Analyst"); }, get question() { return t("Question for the analyst"); }, get decision() { return t("Decision for the team"); }};

function MarketHistory({market}: {market: Build["market"]}) {
	return (
		<details className={styles.full}>
			<summary>{t("Market analysis and discussion")}</summary>
			{market.map(({kind, text}, index) => (
				<div key={index}>
					<strong>{labels[kind]}</strong>
					<Markdown text={text} tone={kind === "report" ? "reply" : "ui"} />
				</div>
			))}
		</details>
	);
}

function Source({url, children}: {url?: string; children: ReactNode}) {
	return url ? (
		<a href={url} target="_blank" rel="noopener noreferrer nofollow">
			{children} <ExternalLinkIcon size={14} aria-hidden="true" />
		</a>
	) : children;
}

function Findings({items, risk = false}: {items: Report["issues"]; risk?: boolean}) {
	if (!items.length) return null;
	return (
		<div className={risk ? styles.risk : styles.issue}>
			<strong>{risk ? t("Possible risks") : t("Confirmed problems")}</strong>
			{items.map(({text, url}, index) => (
				<p key={index}>{text} {url ? <Source url={url}>{t("Source")}</Source> : null}</p>
			))}
		</div>
	);
}

function Decision({directions, build, busy, onDecide}: ReviewProps & Pick<Report, "directions">) {
	const [choice, setChoice] = useState("");
	const [comment, setComment] = useState("");
	const [question, setQuestion] = useState("");
	const [asking, setAsking] = useState(false);
	const [writing, setWriting] = useState(!directions.length);
	const selected = directions.find(item => item.key === choice);
	const note = marketDecision(selected, comment);
	const tooLong = (note?.length ?? 0) > 2000;
	const approve = build.artistId
		? choice ? t("Approve {choice} and request references", {choice}) : t("Approve and request references")
		: build.workers.length
			? choice ? t("Approve {choice} and move on to the plan", {choice}) : t("Approve and move on to the plan")
			: choice ? t("Approve {choice} and start the build", {choice}) : t("Approve and start the build");
	return (
		<>
			{directions.length ? (
				<div className={styles.options} role="group" aria-label={t("Directions")}>
					{directions.map(({key, title, pros, description, cons}) => (
						<button
							key={key}
							type="button"
							className={styles.option}
							aria-pressed={onDecide ? key === choice : undefined}
							aria-label={t("Direction {key}: {title}", {key, title})}
							aria-describedby={`tradeoffs-${key}`}
							disabled={!onDecide || busy}
							onClick={() => {
								setChoice(key === choice ? "" : key);
								setAsking(false);
							}}
						>
							<span className={styles.name}>
								<span className={styles.letter}>{key}</span>
								{title}
								{choice === key ? <CheckIcon size={20} aria-hidden="true" /> : null}
							</span>
							<span className={styles.tradeoffs} id={`tradeoffs-${key}`}>
								{pros || description ? <span><b>{pros ? t("Pros") : t("What it gives")}</b> {pros || description}</span> : null}
								{cons ? <span><b className={styles.cons}>{t("Cons")}</b> {cons}</span> : null}
							</span>
						</button>
					))}
				</div>
			) : null}
			{onDecide ? (
				<>
					{asking || writing ? (
						<Field>
							<FieldLabel htmlFor="market-reply">
								{asking ? t("Question for the analyst") : selected ? t("Notes for the team") : t("Decision for the team")}
							</FieldLabel>
							<Textarea
								key={asking ? "question" : "decision"}
								id="market-reply"
								autoFocus={asking || directions.length > 0}
								rows={3}
								maxLength={2000}
								disabled={busy}
								value={asking ? question : comment}
								onChange={event => (asking ? setQuestion : setComment)(event.target.value)}
							/>
							{!asking && tooLong ? <FieldError>{t("Shorten the decision to 2,000 characters, including the direction title.")}</FieldError> : null}
						</Field>
					) : null}
					<div className={styles.actions}>
						{asking ? (
							<Button disabled={busy || !question.trim()} onClick={() => onDecide("revise", question.trim())}>
								{t("Send question")}
							</Button>
						) : (
							<Button disabled={busy || tooLong || Boolean(directions.length && !note)} onClick={() => onDecide("approve", note)}>
								{approve}
							</Button>
						)}
						<Button variant="outline" disabled={busy} onClick={() => setAsking(!asking)}>
							{asking ? t("Back to the decision") : t("Ask the analyst")}
						</Button>
						{!asking && !writing ? (
							<Button variant="ghost" disabled={busy} onClick={() => setWriting(true)}>
								{selected ? t("Add notes") : t("Suggest your own option")}
							</Button>
						) : null}
					</div>
				</>
			) : null}
			{selected?.test ? (
				<details className={styles.test}>
					<summary>{t("How to test option {choice}", {choice})}</summary>
					<p>{selected.test}</p>
				</details>
			) : null}
		</>
	);
}

function MarketData({online, period, competitors, snapshot}: Report) {
	return (
		<>
			{online.length ? (
				<div className={styles.data}>
					<h3 className={app.h3}><AtmosphereIcon name="analytics" size={24} />{" "}{t("Average players online")}</h3>
					<p className={app.lead}>{period}</p>
					<div className={styles.cells}>
						{online.map(({name, before, after, url}, index) => (
							<div key={index}>
								<Source url={url}>{name}</Source>
								<div className={styles.values}>
									{before} → <strong>{after}</strong>
									<span>{onlineChange({before, after})}</span>
								</div>
							</div>
						))}
					</div>
				</div>
			) : null}
			{competitors.length ? (
				<div className={styles.data}>
					<h3 className={app.h3}><AtmosphereIcon name="layers" size={24} />{" "}{t("Competitors · {length}", {length: competitors.length})}</h3>
					{snapshot ? <p className={app.lead}>{snapshot}</p> : null}
					<div className={styles.cells}>
						{competitors.map(({name, date, url, reason, metrics}, index) => (
							<div key={index}>
								<strong><Source url={url}>{name}</Source></strong>
								{date ? <span className={app.muted}>{date}</span> : null}
								<p>{reason}</p>
								<dl>
									{metrics.map(({label, value}) => (
										<div key={label}>
											<dt>{label}</dt>
											<dd>{value}</dd>
										</div>
									))}
								</dl>
							</div>
						))}
					</div>
				</div>
			) : null}
		</>
	);
}

export function MarketReview({scene, error, ...props}: ReviewProps & {scene: ReactNode; error: string}) {
	const {market} = props.build;
	const latest = market.findLastIndex(item => item.kind === "report");
	const text = market[latest]?.text ?? "";
	const report = useMemo(() => readMarket(text), [text]);
	return (
		<div className={styles.review}>
			{report.lead ? (
				<div className={styles.intro}>
					<div>
						<strong>{t("Analyst")}</strong>
						<p>{report.lead}</p>
					</div>
					<div className={styles.scene}>{scene}</div>
				</div>
			) : null}
			{report.issues.length || report.risks.length ? (
				<div className={styles.findings}>
					<Findings items={report.issues} />
					<Findings items={report.risks} risk />
				</div>
			) : null}
			<Decision {...props} directions={report.directions} />
			{error ? <FieldError>{error}</FieldError> : null}
			<MarketData {...report} />
			{text ? (
				<details className={styles.full}>
					<summary>{t("Full report and sources")}</summary>
					<Markdown text={text} tone="reply" />
				</details>
			) : null}
			{latest > 0 ? <MarketHistory market={market.slice(0, latest)} /> : null}
		</div>
	);
}
