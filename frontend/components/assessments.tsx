"use client";

import {useCallback, useEffect, useId, useState} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {Tooltip, TooltipContent, TooltipTrigger} from "@jourloy/00/ui/tooltip";
import {Link} from "@/components/navigation";
import {api, type Assessment} from "@/lib/api";
import {change, comparable, radarPoint, radarPolygon} from "@/lib/assessments";
import {formatDate} from "@/lib/format";
import {scoreSummary} from "@/lib/issues";
import {rich, t} from "@/lib/language";
import {useIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import runs from "./run-activity.module.css";
import styles from "./assessments.module.css";

/** The last assessment of a project over an earlier one by the same criteria; nothing until there is one. */
export function ProjectAssessments({projectId}: {projectId: string}) {
	const {slug} = useWorkspace();
	const [list, setList] = useState<Assessment[]>([]);
	const load = useCallback(
		() =>
			api.assessments(slug, projectId).then(
				({assessments, criteria}) => setList(comparable(assessments, criteria)),
				() => {} // it stays as it was: the reports are in their issues
			),
		[slug, projectId]
	);
	useEffect(() => void load(), [load]);
	useIssuesChanged(load);
	if (!list.length) return null;
	return (
		<AtmosphereWindow title={t("Project evaluation")} bodyClassName={runs.body}>
			<Radar now={list[0]} earlier={list.slice(1)} />
		</AtmosphereWindow>
	);
}

const average = (item: Assessment) => scoreSummary(item.scores.map(({score}) => score)).average;

function Radar({now, earlier}: {now: Assessment; earlier: Assessment[]}) {
	const {slug} = useWorkspace();
	const id = useId();
	const [picked, setPicked] = useState("");
	const before = earlier.find(item => item.id === picked) ?? earlier[0];
	const axes = now.scores.length;

	const line = (item: Assessment, name: string, past = false) => (
		<li>
			<svg className={styles.sample} data-past={past || undefined} width="28" height="12" aria-hidden="true">
				<line x1="0" x2="28" y1="6" y2="6" />
			</svg>
			<span>
				{rich("{name}, <date>{day}</date>: average {average}", {
					name,
					day: formatDate(item.createdAt),
					date: text => (item.identifier ? <Link href={`/w/${slug}/issue/${item.identifier}`}>{text}</Link> : text),
					average: average(item),
				})}
			</span>
		</li>
	);

	return (
		<div className={styles.layout}>
			<div className={styles.frame}>
				<div className={styles.radar}>
					<svg viewBox="0 0 100 100" aria-hidden="true">
						{[2, 4, 6, 8, 10].map(score => (
							<polygon key={score} className={styles.ring} points={radarPolygon(Array(axes).fill(score))} />
						))}
						{now.scores.map(({name}, index) => {
							const {x, y} = radarPoint(index, axes, 10);
							return <line key={name} className={styles.ring} x1="50" y1="50" x2={x} y2={y} />;
						})}
						{before ? (
							<polygon
								className={styles.shape}
								data-past
								points={radarPolygon(before.scores.map(({score}) => score))}
							/>
						) : null}
						<polygon className={styles.shape} points={radarPolygon(now.scores.map(({score}) => score))} />
					</svg>
					<Tooltip<number>>
						{({payload}) => (
							<>
								{now.scores.map(({name, score}, index) => {
									const {x, y} = radarPoint(index, axes, score);
									const edge = radarPoint(index, axes, 11);
									return (
										<div key={name}>
											<span
												className={styles.axis}
												aria-hidden="true"
												style={{
													left: `${edge.x}%`,
													top: `${edge.y}%`,
													translate: `${edge.x - 100}% ${edge.y - 100}%`,
												}}
											>
												<b>{index + 1}</b>
												<span>{t(name)}</span>
											</span>
											<TooltipTrigger
												payload={index}
												delay={0}
												className={styles.point}
												style={{left: `${x}%`, top: `${y}%`}}
												render={<span role="img" aria-label={t("{name}: {score} out of 10", {name: t(name), score})} />}
											/>
										</div>
									);
								})}
								<TooltipContent>
									{payload === undefined ? null : (
										<>
											{before ? t("{name}: {score} out of 10, was {score2}", {name: t(now.scores[payload].name), score: now.scores[payload].score, score2: before.scores[payload].score}) : t("{name}: {score} out of 10", {name: t(now.scores[payload].name), score: now.scores[payload].score})}
										</>
									)}
								</TooltipContent>
							</>
						)}
					</Tooltip>
				</div>
			</div>
			<div className={styles.side}>
				<ul className={styles.legend}>
					{line(now, t("Latest evaluation"))}
					{before ? line(before, t("Previous"), true) : null}
				</ul>
				{earlier.length > 1 ? (
					<Field className={styles.pick}>
						<FieldLabel htmlFor={id}>{t("Compare with")}</FieldLabel>
						<NativeSelect id={id} value={before.id} onChange={event => setPicked(event.target.value)}>
							{earlier.map(item => (
								<NativeSelectOption key={item.id} value={item.id}>
									{t("{date}, average {average}", {date: formatDate(item.createdAt), average: average(item)})}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</Field>
				) : null}
				<Table aria-label={t("Scores by criterion")}>
					<TableHeader>
						<TableRow>
							<TableHead>{t("Criterion")}</TableHead>
							<TableHead numeric>{t("Score")}</TableHead>
							{before ? <TableHead numeric>{t("Change")}</TableHead> : null}
						</TableRow>
					</TableHeader>
					<TableBody>
						{now.scores.map(({name, score}, index) => (
							<TableRow key={name}>
								<TableCell className={styles.name}>
									<span className={styles.number}>{index + 1}</span> {t(name)}
								</TableCell>
								<TableCell numeric>{score}</TableCell>
								{before ? <TableCell numeric>{change(score, before.scores[index].score)}</TableCell> : null}
							</TableRow>
						))}
					</TableBody>
				</Table>
				{before ? null : (
					<p className={app.muted}>
						{t("To compare results, start a new evaluation and leave its description empty: the criteria will be the same.")}
					</p>
				)}
			</div>
		</div>
	);
}
