import layerStyles from "./motion-layer.module.css";

/**
 * The classes of the shared motion rules (`motion-layer.module.css`): the motion runtime puts `enterClass` on the elements that
 * enter once and `magneticClass` on the ones that drift toward the cursor. Nothing here is
 * public API; the file exists so the runtime and the CSS agree on the hashed names.
 */
export const enterClass: string = layerStyles.enter!;
export const magneticClass: string = layerStyles.magnetic!;
