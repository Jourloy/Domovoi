"use client";

import {
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenu,
	DropdownMenuTrigger,
} from "@/components/cast/dropdown-menu";
import {Button} from "@/components/cast/button";
import type {Issue, TeamRole} from "@/lib/api";
import {t} from "@/lib/language";
import {givable, roleKey, roleName} from "@/lib/roles";
import {SkillIcon} from "./skill-icon";
import styles from "./pickers.module.css";

const NONE = "__none__";

/** Whom of the project's team an issue is for; without a role and an assignee the lead does it. */
export function RolePicker({
	team,
	value,
	onChange,
	layout = "row",
}: {
	team: TeamRole[];
	value: Issue["role"];
	onChange: (roleId: string | null) => void;
	layout?: "row" | "chip";
}) {
	const roles = givable(team);
	const chosen = roles.find(role => roleKey(role) === value?.id);
	const text = chosen ? roleName(chosen) : (value?.name ?? t("No role"));
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={<Button variant={layout === "chip" ? "outline" : "ghost"} size="sm" className={styles[layout]} />}
				aria-label={t("Role: {text}", {text})}
			>
				<SkillIcon skill={chosen?.skill ?? value?.skill ?? "custom"} size={16} />
				<span className={styles.text}>{text}</span>
			</DropdownMenuTrigger>
			<DropdownMenuContent>
				<DropdownMenuRadioGroup
					value={value?.id ?? NONE}
					onValueChange={id => {
						const next = id === NONE ? null : id;
						if (next !== (value?.id ?? null)) onChange(next);
					}}
				>
					<DropdownMenuRadioItem closeOnClick value={NONE}>{t("No role")}</DropdownMenuRadioItem>
					<DropdownMenuSeparator />
					{roles.map(role => (
						<DropdownMenuRadioItem closeOnClick key={role.id} value={roleKey(role)}>
							<SkillIcon skill={role.skill} size={16} />
							{roleName(role)}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
