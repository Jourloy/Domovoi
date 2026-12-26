import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereWindow as Plain, type AtmosphereWindowProps} from "@jourloy/00/components/AtmosphereWindow";

/** The window of 00 as a calm figure: its striped bar stays, the outline and the shadow are the figure's. */
export function AtmosphereWindow(props: AtmosphereWindowProps) {
	return <Plain {...atmosphereCastProps("paper", {radius: 8})} {...props} />;
}
