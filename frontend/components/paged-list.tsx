"use client";

import {SearchIcon} from "lucide-react";
import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Button} from "@/components/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {t} from "@/lib/language";
import {useIssuesChanged} from "./create-issue";
import own from "./admin.module.css";
import list from "./issues.module.css";

/** As many as the API gives at a time. */
export const PAGE = 50;

/** What is typed, and the same once the typing stops. */
export function useSearch() {
	const [query, setQuery] = useState("");
	const [q, setQ] = useState("");
	useEffect(() => {
		const timer = window.setTimeout(() => setQ(query.trim()), 250);
		return () => window.clearTimeout(timer);
	}, [query]);
	return {query, setQuery, q};
}

export function SearchField({label, value, onChange}: {label: string; value: string; onChange: (value: string) => void}) {
	return (
		<div className={list.search}>
			<SearchIcon aria-hidden="true" size={16} strokeWidth={1.5} className={list.searchIcon} />
			<Input
				aria-label={label}
				placeholder={label}
				value={value}
				maxLength={200}
				onChange={event => onChange(event.target.value)}
				className={list.searchInput}
			/>
		</div>
	);
}

/** A list of the API by pages that follows the changes of the workspace. Another `load` starts from the first page. */
export function PagedList<T>({
	load,
	empty,
	children,
}: {
	load: (offset: number) => Promise<{items: T[]; total: number}>;
	empty: ReactNode;
	children: (items: T[]) => ReactNode;
}) {
	const [page, setPage] = useState({load, offset: 0});
	const offset = page.load === load ? page.offset : 0;
	const [data, setData] = useState<{items: T[]; total: number; offset: number} | null>(null);
	const [failed, setFailed] = useState(false);
	const [turn, setTurn] = useState(0);
	const reload = useCallback(() => setTurn(last => last + 1), []);
	useIssuesChanged(reload);

	useEffect(() => {
		// An answer to an earlier request does not replace a later one.
		let current = true;
		load(offset).then(
			next => {
				if (!current) return;
				setData({...next, offset});
				setFailed(false);
			},
			() => {
				if (current) setFailed(true);
			}
		);
		return () => {
			current = false;
		};
	}, [load, offset, turn]);

	if (failed) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{t("Could not load the list")}</EmptyTitle>
					<EmptyDescription>{t("The server did not respond. Nothing has changed.")}</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button onClick={reload}>{t("Try again")}</Button>
				</EmptyContent>
			</Empty>
		);
	}
	if (data === null) {
		return (
			<div className={list.skeleton} aria-busy="true" aria-label={t("Loading the list")}>
				{[0, 1, 2, 3].map(row => (
					<Skeleton key={row} className={list.skeletonRow} />
				))}
			</div>
		);
	}
	if (data.total === 0) return empty;
	return (
		<>
			{children(data.items)}
			{data.total > PAGE ? (
				<div className={own.pager}>
					<p className={list.summary} role="status">
						{t("{offset}–{offset2} of {total}", {offset: data.offset + 1, offset2: data.offset + data.items.length, total: data.total})}
					</p>
					<Button variant="outline" disabled={offset === 0} onClick={() => setPage({load, offset: offset - PAGE})}>
						{t("Back")}
					</Button>
					<Button
						variant="outline"
						disabled={offset + PAGE >= data.total}
						onClick={() => setPage({load, offset: offset + PAGE})}
					>
						{t("Next")}
					</Button>
				</div>
			) : null}
		</>
	);
}
