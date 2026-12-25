import {useLayoutEffect, useRef, useState} from "react";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type AskRule, type Roles, type TeamRole} from "@/lib/api";
import {t} from "@/lib/language";
import {askOf, givable, inputOfRole, roleKey, roleName} from "@/lib/roles";
import {UserAvatar} from "./icons";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import team from "./team.module.css";
import styles from "./asks.module.css";

/** The same limit is in the API. */
const MOST = 5;

/** Which role may ask which while it works. The rules of the chosen one are wires to the others. */
export function Asks({
	team: roles,
	standards,
	projectId,
	onSaved,
}: {
	team: TeamRole[];
	standards: NonNullable<Roles["askStandards"]>;
	projectId: string | null;
	onSaved: () => Promise<void>;
}) {
	const ws = useWorkspace();
	const [chosen, setChosen] = useState("");
	/** What has been set and is not in `roles` yet. */
	const [draft, setDraft] = useState<AskRule[] | null>(null);
	const askers = roles.filter(role => role.enabled && role.hands.length > 0 && role.skill !== "checker");
	const from = askers.find(role => roleKey(role) === chosen) ?? askers[0];
	const others = givable(roles).filter(role => role !== from);
	const asker = draft && from ? {...from, asks: draft} : from;

	const board = useRef<HTMLDivElement>(null);
	const [wires, setWires] = useState<Record<string, {path: string; x: number; y: number}>>({});
	const shape = others.map(role => role.id).join();
	const fromId = from?.id;
	useLayoutEffect(() => {
		const root = board.current;
		if (!root) return;
		const measure = () => {
			const box = root.getBoundingClientRect();
			const start = root.querySelector("[aria-pressed=true][data-from]")?.getBoundingClientRect();
			if (!start) return;
			const [x1, y1] = [start.right - box.left, start.top + start.height / 2 - box.top];
			const next: typeof wires = {};
			for (const row of root.querySelectorAll<HTMLElement>("[data-to]")) {
				const end = row.getBoundingClientRect();
				const [x, y] = [end.left - box.left, end.top + end.height / 2 - box.top];
				next[row.dataset.to!] = {path: `M${x1} ${y1}C${x1 + 55} ${y1} ${x - 55} ${y} ${x - 3} ${y}`, x, y};
			}
			setWires(next);
		};
		// It also calls back at once for what it begins to watch.
		const observer = new ResizeObserver(measure);
		observer.observe(root);
		for (const row of root.querySelectorAll("[data-to]")) observer.observe(row);
		return () => observer.disconnect();
	}, [fromId, shape]);

	if (!from || !asker) return null;
	const set = async (to: TeamRole, rule: Omit<AskRule, "roleId">) => {
		if (draft) return; // One is being saved.
		const asks = [...(from.asks ?? []).filter(item => item.roleId !== roleKey(to)), {roleId: roleKey(to), ...rule}];
		setDraft(asks);
		try {
			const input = {...inputOfRole(from), asks};
			// A role of the workspace gets the project's version of it, which has the files of the role anyway.
			await (projectId && !from.projectId
				? api.createRole(ws.slug, {...input, files: [], projectId, baseId: from.id})
				: api.saveRole(ws.slug, from.id, input));
			await onSaved();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save who may ask whom. Try again.")), type: "error"});
		} finally {
			setDraft(null);
		}
	};

	return (
		<section className={team.sheet} aria-labelledby="asks-title">
			<h3 id="asks-title" className={app.h3}>{t("Who may ask whom")}</h3>
			<p className={app.muted}>
				{t("An agent at work can ask another role for a part of it, such as references. It ends its run, waits for the result and goes on in the same conversation.")}
			</p>
			{others.length || askers.length > 1 ? (
				<div ref={board} className={styles.board}>
					<svg className={styles.wires} aria-hidden="true">
						{others.map(role => {
							const {mode} = askOf(asker, role, standards);
							const wire = wires[role.id];
							return wire && mode !== "no" ? (
								<g key={role.id} data-mode={mode}>
									<path d={wire.path} />
									<rect x={wire.x - 8} y={wire.y - 4} width="8" height="8" />
								</g>
							) : null;
						})}
					</svg>
					<div className={styles.from} role="group" aria-label={t("Who asks")}>
						{askers.map(role => (
							<button key={role.id} type="button" data-from aria-pressed={role === from} disabled={Boolean(draft)} onClick={() => setChosen(roleKey(role))}>
								<UserAvatar user={ws.member(role.hands[0].agentId) ?? null} size="sm" />
								{roleName(role)}
							</button>
						))}
					</div>
					<ul className={styles.to}>
						{others.map(role => {
							const {mode, max} = askOf(asker, role, standards);
							const name = roleName(role);
							return (
								<li key={role.id} data-to={role.id}>
									<span className={styles.who}>
										<UserAvatar user={ws.member(role.hands[0].agentId) ?? null} size="sm" />
										{name}
									</span>
									{mode === "free" ? (
										<NativeSelect
											size="sm"
											aria-label={t("{role}: how much for one issue", {role: name})}
											value={max}
											onChange={event => void set(role, {mode, max: Number(event.target.value)})}
										>
											{Array.from({length: MOST}, (_, i) => i + 1).map(n => (
												<NativeSelectOption key={n} value={n}>{t("up to {n} per issue", {n})}</NativeSelectOption>
											))}
										</NativeSelect>
									) : null}
									<ToggleGroup
										aria-label={t("{role}: may {asker} ask it", {role: name, asker: roleName(from)})}
										variant="outline"
										size="sm"
										value={[mode]}
										onValueChange={([next]) => next && void set(role, {mode: next as AskRule["mode"], max})}
									>
										<ToggleGroupItem value="no">{t("Never##ask")}</ToggleGroupItem>
										<ToggleGroupItem value="ask">{t("Asks me first")}</ToggleGroupItem>
										<ToggleGroupItem value="free">{t("On its own##ask")}</ToggleGroupItem>
									</ToggleGroup>
								</li>
							);
						})}
						{others.length ? null : <li>{t("There is nobody else to ask yet.")}</li>}
					</ul>
				</div>
			) : (
				<p className={app.muted}>{t("There is nobody to ask yet: add a role.")}</p>
			)}
		</section>
	);
}
