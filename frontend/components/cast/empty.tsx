import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {Empty as Plain, type EmptyProps} from "@jourloy/00/ui/empty";

export * from "@jourloy/00/ui/empty";

/** An empty state on a calm figure of its own. */
export function Empty(props: EmptyProps) {
	return <Plain {...atmosphereCastProps("paper", {radius: 16})} {...props} />;
}
