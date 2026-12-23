import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {channelGrids, channelHref, channelNames, channelText, type Channel} from "@/lib/channels";
import {labelGrids} from "@/lib/labels";
import {cells} from "./label";
import styles from "./channel.module.css";

/** The pixel sign of a network in the steps of the product's colour, 16 px. Without `label` its name stands next to it. */
export function ChannelMark({channel, label = false}: {channel: Channel; label?: boolean}) {
	const name = channelNames[channel];
	// The letter has a meaning of its own in the catalog of 00, and so has the globe in the one of labels.
	if (channel === "email") {
		return <AtmosphereIcon name="email" motion="never" className={styles.mark} label={label ? name : undefined} />;
	}
	const rows = channel === "website" ? labelGrids.globe : channelGrids[channel];
	return (
		<svg
			className={styles.mark}
			width="16"
			height="16"
			viewBox="0 0 16 16"
			shapeRendering="crispEdges"
			{...(label ? {role: "img", "aria-label": name} : {"aria-hidden": true})}
		>
			{label ? <title>{name}</title> : null}
			<path className={styles.fill} d={cells(rows, "+")} />
			<path className={styles.line} d={cells(rows, "#")} />
		</svg>
	);
}

/** An address of a contact: it opens where the network has a page for it. */
export function ChannelAddress({channel, value}: {channel: Channel; value: string}) {
	const href = channelHref(channel, value);
	const text = channelText(value);
	if (!href) return <span>{text}</span>;
	const outside = href.startsWith("http");
	return (
		<a href={href} {...(outside ? {target: "_blank", rel: "noopener noreferrer"} : {})}>
			{text}
		</a>
	);
}
