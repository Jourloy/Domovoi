import {
	BoxIcon,
	ClapperboardIcon,
	CodeIcon,
	CrownIcon,
	HandshakeIcon,
	PaletteIcon,
	PenLineIcon,
	PuzzleIcon,
	ScanSearchIcon,
	SearchIcon,
	Volume2Icon,
	type LucideIcon,
} from "lucide-react";
import type {Skill} from "@/lib/api";

const icons: Record<Skill, LucideIcon> = {
	lead: CrownIcon,
	artist: PaletteIcon,
	modeller: BoxIcon,
	animator: ClapperboardIcon,
	checker: ScanSearchIcon,
	developer: CodeIcon,
	sound: Volume2Icon,
	writer: PenLineIcon,
	researcher: SearchIcon,
	sales: HandshakeIcon,
	custom: PuzzleIcon,
};

/** What a role is good at. */
export function SkillIcon({skill, size = 20}: {skill: Skill; size?: number}) {
	const Icon = icons[skill];
	return <Icon aria-hidden="true" size={size} strokeWidth={1.5} />;
}
