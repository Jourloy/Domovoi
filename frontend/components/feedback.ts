import {toast} from "@jourloy/00/ui/toast";
import {errorText} from "@/lib/api";
import {t} from "@/lib/language";

export function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

export async function copy(text: string, what: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: t("{what} copied", {what})});
	} catch {
		toast.add({title: t("Could not copy. Select the text and copy it manually."), type: "error"});
	}
}
