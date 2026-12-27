import {atmosphereCastProps} from "../components/AtmosphereCast";
import {Empty as Plain, type EmptyProps} from "../ui/empty";

export * from "../ui/empty";

/** An empty state on a calm figure of its own. */
export function Empty(props: EmptyProps) {
	return <Plain {...atmosphereCastProps("paper", {radius: 16})} {...props} />;
}
