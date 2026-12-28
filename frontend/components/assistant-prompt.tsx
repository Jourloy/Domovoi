"use client";

import {CheckIcon, CopyIcon} from "lucide-react";
import {useEffect, useState, type ComponentProps} from "react";
import {Button} from "@jourloy/00/cast/button";
import {toast} from "@jourloy/00/ui/toast";
import {assistantPrompt} from "@/lib/assistant";
import {t} from "@/lib/language";

/** Copies what to send to an AI assistant, for this very server. */
export function CopyPrompt({script, invite, ...props}: {script: string; invite?: string} & Pick<ComponentProps<typeof Button>, "variant" | "size">) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = window.setTimeout(() => setCopied(false), 2000);
		return () => window.clearTimeout(timer);
	}, [copied]);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(assistantPrompt({script, site: window.location.origin, invite}));
			setCopied(true);
		} catch {
			toast.add({title: t("Could not copy the prompt. Allow this page to use the clipboard and try again."), type: "error"});
		}
	};
	const Icon = copied ? CheckIcon : CopyIcon;
	return (
		<Button {...props} type="button" onClick={() => void copy()}>
			<Icon aria-hidden="true" strokeWidth={1.5} />
			<span aria-live="polite">{copied ? t("Prompt copied") : t("Copy prompt")}</span>
		</Button>
	);
}
