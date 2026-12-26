"use client";

import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import type {Label} from "@/lib/api";
import {labelColors, labelGrids, labelIcons, type LabelColor, type LabelIcon, type LabelLook} from "@/lib/labels";
import {t} from "@/lib/language";
import {useWorkspace} from "./workspace";
import styles from "./label.module.css";

const keys = <T extends string>(names: Record<T, unknown>) => Object.keys(names) as T[];

/** An icon the API has learnt before this page counts too: it is shown as the tag. */
function drawnHere(icon: LabelIcon): icon is keyof typeof labelGrids {
	return icon in labelGrids || !(icon in labelIcons);
}

/** The cells of one kind as a single path, a rectangle for each run in a row. */
export function cells(rows: string[], cell: "#" | "+") {
	return rows
		.flatMap((row, y) =>
			[...row.matchAll(/([#+])\1*/g)]
				.filter(run => run[1] === cell)
				.map(run => `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`)
		)
		.join("");
}

/**
 * The icon of a label or a project in its colour, still; the name always stands next to it. 16 px, 32 px beside the title of
 * a page; `menu` is for the dark menu on the left.
 */
export function LabelMark({color, icon, place}: LabelLook & {place?: "menu" | "title"}) {
	const className = `${styles.look} ${styles[color] ?? ""} ${styles.mark} ${place ? styles[place] : ""}`;
	if (!drawnHere(icon)) return <AtmosphereIcon name={icon} motion="never" className={className} />;
	const rows = labelGrids[icon] ?? labelGrids.tag;
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
			<path className={styles.fill} d={cells(rows, "+")} />
			<path className={styles.line} d={cells(rows, "#")} />
		</svg>
	);
}

/** The icon of a project that is known by its id. */
export function ProjectMark({id}: {id: string}) {
	const project = useWorkspace().projects.find(item => item.id === id);
	return project ? <LabelMark color={project.color} icon={project.icon} /> : null;
}

export function LabelBadge({label}: {label: Label}) {
	return (
		<Badge variant="secondary" className={`${styles.look} ${styles[label.color] ?? ""} ${styles.badge}`}>
			<LabelMark {...label} />
			<span className={styles.name}>{label.name}</span>
		</Badge>
	);
}

/** A button with the look of a label or a project; it opens the palette and the icons. Each choice is reported at once. */
export function LabelLookPicker({
	label,
	value,
	onChange,
}: {
	label: string;
	value: LabelLook;
	onChange: (change: Partial<LabelLook>) => void;
}) {
	return (
		<Popover>
			<PopoverTrigger render={<Button variant="outline" size="icon" />} aria-label={label} title={t("Color and icon")}>
				<LabelMark {...value} />
			</PopoverTrigger>
			<PopoverContent align="start" aria-label={label} className={styles.popover}>
				<ToggleGroup<LabelColor>
					aria-label={t("Color")}
					size="sm"
					className={styles.colors}
					value={[value.color]}
					onValueChange={([color]) => color && onChange({color})}
				>
					{keys(labelColors).map(color => (
						<ToggleGroupItem
							key={color}
							value={color}
							aria-label={labelColors[color]}
							title={labelColors[color]}
							className={`${styles.look} ${styles[color]} ${styles.option}`}
						>
							<span className={styles.swatch} />
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<ToggleGroup<LabelIcon>
					aria-label={t("Icon")}
					size="sm"
					className={styles.icons}
					value={[value.icon]}
					onValueChange={([icon]) => icon && onChange({icon})}
				>
					{keys(labelIcons).map(icon => (
						<ToggleGroupItem
							key={icon}
							value={icon}
							aria-label={labelIcons[icon]}
							title={labelIcons[icon]}
							className={`${styles.look} ${styles[value.color] ?? ""} ${styles.option}`}
						>
							<LabelMark color={value.color} icon={icon} />
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</PopoverContent>
		</Popover>
	);
}
