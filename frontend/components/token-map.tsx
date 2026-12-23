"use client";

import {ChevronDownIcon} from "lucide-react";
import {useCallback, useState} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {Tooltip, TooltipContent, TooltipTrigger} from "@jourloy/00/ui/tooltip";
import type {TokenCell} from "@/lib/api";
import {count} from "@/lib/format";
import {level} from "@/lib/run-activity";
import {formatTokens, runKindNames} from "@/lib/runs";
import {tokenMap} from "@/lib/token-map";
import app from "./app.module.css";
import runs from "./run-activity.module.css";
import styles from "./token-map.module.css";

const HEIGHT = 380;
const projectName = (cell: {project: string | null}) => cell.project ?? "No project";
const kindName = (cell: TokenCell) => runKindNames[cell.kind] ?? cell.kind;
const perRun = (cell: TokenCell) => cell.tokens / cell.runs;

/** Where the tokens of the period went: projects, and kinds of work inside them. */
export function TokenMap({cells}: {cells: TokenCell[]}) {
	const [width, setWidth] = useState(0);
	const measure = useCallback((node: HTMLDivElement | null) => {
		if (!node) return;
		const observer = new ResizeObserver(() => setWidth(node.clientWidth));
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	if (!cells.length) return null;

	const total = cells.reduce((sum, cell) => sum + cell.tokens, 0);
	const dearest = Math.max(...cells.map(perRun));
	const share = (tokens: number) => {
		const percent = (tokens / total) * 100;
		return percent < 1 ? "less than 1%" : `${Math.round(percent)}%`;
	};
	const about = (cell: TokenCell) =>
		`${formatTokens(cell.tokens)}\u00a0tokens, ${share(cell.tokens)}. ${count(cell.runs, ["run", "runs"])}, ${formatTokens(perRun(cell))} on average`;
	const areas = tokenMap(cells, width, HEIGHT);
	const [largest] = cells;

	return (
		<AtmosphereWindow title="Token map" bodyClassName={runs.body}>
			<p className={app.muted}>
				The larger the rectangle, the more tokens were spent. Most of all: {projectName(largest)}, “{kindName(largest)}”,{" "}
				{share(largest.tokens)}.
			</p>
			<div ref={measure} className={styles.map} style={{height: HEIGHT}}>
				<Tooltip<TokenCell>>
					{({payload}) => (
						<>
							{areas.map(area => (
								<div
									key={area.id}
									role="group"
									aria-label={area.name ?? "No project"}
									className={styles.project}
									style={{left: area.x, top: area.y, width: area.width, height: area.height}}
								>
									{area.named ? (
										<p className={styles.name}>
											<b>{area.name ?? "No project"}</b> {share(area.tokens)}
										</p>
									) : null}
									{area.cells.map(cell => (
										<TooltipTrigger
											key={cell.kind}
											payload={cell}
											delay={0}
											className={styles.cell}
											data-level={level(perRun(cell), dearest)}
											style={{left: cell.x, top: cell.y, width: cell.width, height: cell.height}}
											render={
												<span
													role="img"
													aria-label={`${projectName(cell)}, ${kindName(cell)}: ${about(cell)}`}
												/>
											}
										>
											{cell.width >= 84 && cell.height >= 52 ? (
												<span className={styles.label}>
													<span>{kindName(cell)}</span>
													<b>{formatTokens(cell.tokens)}</b>
												</span>
											) : null}
										</TooltipTrigger>
									))}
								</div>
							))}
							<TooltipContent>
								{payload ? (
									<>
										{projectName(payload)}, {kindName(payload)}
										<br />
										{about(payload)}
									</>
								) : null}
							</TooltipContent>
						</>
					)}
				</Tooltip>
			</div>
			<p className={runs.scale}>
				Average run is cheaper
				{[1, 2, 3, 4].map(step => (
					<span key={step} className={styles.swatch} data-level={step} aria-hidden="true" />
				))}
				more expensive
			</p>
			<Collapsible>
				<CollapsibleTrigger className={runs.more}>
					<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
					Map as a table
				</CollapsibleTrigger>
				<CollapsibleContent>
					<Table aria-label="Tokens by project and type of work">
						<TableHeader>
							<TableRow>
								<TableHead>Project</TableHead>
								<TableHead>Type of work</TableHead>
								<TableHead numeric>Tokens</TableHead>
								<TableHead numeric>Share</TableHead>
								<TableHead numeric>Runs</TableHead>
								<TableHead numeric>Per run</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{cells.map(cell => (
								<TableRow key={`${cell.projectId} ${cell.kind}`}>
									<TableCell>{projectName(cell)}</TableCell>
									<TableCell>{kindName(cell)}</TableCell>
									<TableCell numeric>{formatTokens(cell.tokens)}</TableCell>
									<TableCell numeric>{share(cell.tokens)}</TableCell>
									<TableCell numeric>{cell.runs}</TableCell>
									<TableCell numeric>{formatTokens(perRun(cell))}</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CollapsibleContent>
			</Collapsible>
		</AtmosphereWindow>
	);
}
